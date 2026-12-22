import { estimateTokens } from '../ai/tokens.js';
import type { ExtractedPage } from './extract/index.js';

// Splits a document into passages small enough to search and cite. Each one stays within a section
// where it can, and repeats the end of the passage before it so that no sentence loses its context.

export const TARGET_TOKENS = 600;
export const MAX_TOKENS = 800;
export const OVERLAP_TOKENS = 80;
/** Shorter sections are kept together with the next one. */
const MIN_SECTION_TOKENS = 100;
const MAX_HEADING_TOKENS = 60;
const SEPARATOR = '\n\n';

export interface Chunk {
  text: string;
  kind: 'text' | 'table';
  /** The headings the text is under, such as "Fees > Late payment". */
  sectionPath: string | null;
  pageStart: number | null;
  pageEnd: number | null;
  /** Where each page starts in the text. Null for formats without pages. */
  pageOffsets: { page: number; offset: number }[] | null;
  tokenCount: number;
}

type Page = Pick<ExtractedPage, 'page' | 'text'>;

interface Block {
  kind: 'heading' | 'text' | 'table';
  text: string;
  page: number | null;
  path: string[];
}

/** Such as "Table 3: Population by region". */
const CAPTION =
  /^(?:\*\*|_)?(?:table|tab\.|schedule|exhibit|appendix|figure)\s+[\w.-]+|:(?:\*\*|_)?$/i;
const MAX_CAPTION_LENGTH = 200;

function captionOf(block: Block | undefined): string | undefined {
  if (block?.kind !== 'text' || block.text.length > MAX_CAPTION_LENGTH) return undefined;
  if (block.text.includes('\n') || !CAPTION.test(block.text)) return undefined;
  return block.text.replace(/\*\*|__/g, '').replace(/:$/, '');
}

const TABLE_ROW = /^\s*\|/;
const TABLE_SEPARATOR = /^\s*\|(\s*:?-+:?\s*\|)+\s*$/;

function parseBlocks(pages: Page[]): Block[] {
  const blocks: Block[] = [];
  let headings: { level: number; text: string }[] = [];

  for (const { page, text } of pages) {
    const lines = text.split('\n');
    let paragraph: string[] = [];
    const add = (kind: Block['kind'], content: string) =>
      blocks.push({ kind, text: content, page, path: headings.map((heading) => heading.text) });
    const endParagraph = () => {
      if (paragraph.some((line) => line.trim())) add('text', paragraph.join('\n'));
      paragraph = [];
    };

    let inCode = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
      const [, marks, title] = (!inCode && /^(#{1,6})\s+(.+?)\s*#*$/.exec(line)) || [];

      if (marks && title && estimateTokens(title) <= MAX_HEADING_TOKENS) {
        endParagraph();
        headings = headings.filter((heading) => heading.level < marks.length);
        headings.push({ level: marks.length, text: title.replace(/\*\*|__/g, '') });
        add('heading', line);
      } else if (!inCode && TABLE_ROW.test(line) && TABLE_SEPARATOR.test(lines[i + 1] ?? '')) {
        endParagraph();
        const start = i;
        while (TABLE_ROW.test(lines[i + 1] ?? '')) i++;
        add('table', lines.slice(start, i + 1).join('\n'));
      } else if (line.trim() === '' && !inCode) {
        endParagraph();
      } else {
        paragraph.push(line);
      }
    }
    endParagraph();
  }
  return blocks;
}

const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

/** Sentences with the space that follows them, so joining them gives back the text. */
const sentences = (text: string) => [...segmenter.segment(text)].map(({ segment }) => segment);

/** Cuts text without usable sentence breaks, at spaces if there are any. */
function cut(text: string, maxTokens: number): string[] {
  const parts: string[] = [];
  let part = '';
  for (const word of text.match(/\S+\s*|\s+/g) ?? []) {
    // Even a token per character stays within the limit.
    const pieces = estimateTokens(word) > maxTokens ? (word.match(/.{1,400}/gsu) ?? []) : [word];
    for (const piece of pieces) {
      if (part && estimateTokens(part + piece) > maxTokens) {
        parts.push(part);
        part = '';
      }
      part += piece;
    }
  }
  if (part) parts.push(part);
  return parts;
}

/** Splits a long text into parts of at most `maxTokens`, between sentences where possible. */
function splitText(text: string, maxTokens: number): string[] {
  if (estimateTokens(text) <= maxTokens) return [text];
  const parts: string[] = [];
  let part = '';
  for (const sentence of sentences(text)) {
    const pieces = estimateTokens(sentence) > maxTokens ? cut(sentence, maxTokens) : [sentence];
    for (const piece of pieces) {
      if (part && estimateTokens(part + piece) > maxTokens) {
        parts.push(part);
        part = '';
      }
      part += piece;
    }
  }
  if (part.trim()) parts.push(part);
  return parts.map((value) => value.trimEnd());
}

/** Splits a long table between rows. Every part repeats the header, so it makes sense alone. */
function splitTable(table: string): string[] {
  if (estimateTokens(table) <= MAX_TOKENS) return [table];
  const [header = '', separator = '', ...rows] = table.split('\n');
  const head = `${header}\n${separator}`;
  // With a header this large there would be no room for rows.
  if (estimateTokens(head) > TARGET_TOKENS / 2) return splitText(table, TARGET_TOKENS);

  const room = MAX_TOKENS - estimateTokens(head) - 1;
  const parts: string[] = [];
  let part = '';
  for (const row of rows.flatMap((text) => splitText(text, room))) {
    if (part && estimateTokens(`${part}\n${row}`) > room) {
      parts.push(`${head}\n${part}`);
      part = '';
    }
    part += part ? `\n${row}` : row;
  }
  if (part) parts.push(`${head}\n${part}`);
  return parts;
}

/** The last sentences of a text, up to the size of the overlap. */
function ending(text: string): string {
  let result = '';
  for (const sentence of sentences(text).reverse()) {
    if (estimateTokens(sentence + result) > OVERLAP_TOKENS) break;
    result = sentence + result;
  }
  return result.trim();
}

function commonPath(paths: string[][]): string[] {
  const [first = [], ...others] = paths;
  const end = first.findIndex((heading, i) => others.some((path) => path[i] !== heading));
  return end === -1 ? first : first.slice(0, end);
}

export function chunkDocument(pages: Page[]): Chunk[] {
  const chunks: Chunk[] = [];
  let current: Block[] = [];
  /** How many blocks of `current` are only there as overlap. */
  let repeated = 0;

  const join = (blocks: Block[]) => blocks.map((block) => block.text).join(SEPARATOR);
  const size = () => estimateTokens(join(current));
  const add = (blocks: Block[], text: string, kind: Chunk['kind']) => {
    // A heading above the first subsection shouldn't widen the path.
    const body = blocks.filter((block) => block.kind !== 'heading');
    const paths = (body.length ? body : blocks).map((block) => block.path);
    const numbers = blocks.flatMap(({ page }) => (page === null ? [] : [page]));
    const pageOffsets: NonNullable<Chunk['pageOffsets']> = [];
    let offset = 0;
    for (const block of blocks) {
      if (block.page !== null && pageOffsets.at(-1)?.page !== block.page) {
        pageOffsets.push({ page: block.page, offset });
      }
      offset += block.text.length + SEPARATOR.length;
    }
    chunks.push({
      text,
      kind,
      sectionPath: commonPath(paths).join(' > ') || null,
      pageStart: numbers.length ? Math.min(...numbers) : null,
      pageEnd: numbers.length ? Math.max(...numbers) : null,
      pageOffsets: pageOffsets.length ? pageOffsets : null,
      tokenCount: estimateTokens(text),
    });
  };
  const flush = () => {
    if (current.length > repeated) add(current, join(current), 'text');
    current = [];
    repeated = 0;
  };

  const blocks = parseBlocks(pages);
  let previousTable: { header: string; caption: string | undefined; next: number } | undefined;
  for (const [i, block] of blocks.entries()) {
    if (block.kind === 'table') {
      const [header = ''] = block.text.split('\n');
      // On its next page, a table repeats its header but not its caption.
      const continued = previousTable?.next === i && previousTable.header === header;
      const caption = continued ? previousTable?.caption : captionOf(blocks[i - 1]);
      previousTable = { header, caption, next: i + 1 };
      const table = caption ? { ...block, path: [...block.path, caption] } : block;
      // A heading directly above the table is already in the table's section path.
      if (current.some(({ kind }) => kind !== 'heading')) flush();
      current = [];
      repeated = 0;
      for (const part of splitTable(block.text)) add([table], part, 'table');
      continue;
    }

    if (block.kind === 'heading') {
      const last = current.at(-1);
      if (last && last.kind !== 'heading' && size() >= MIN_SECTION_TOKENS) flush();
    }

    for (const text of splitText(block.text, TARGET_TOKENS)) {
      const unit = { ...block, text };
      const hasBody = current.slice(repeated).some(({ kind }) => kind === 'text');
      const combined = estimateTokens(join([...current, unit]));
      if (combined > MAX_TOKENS || (hasBody && combined > TARGET_TOKENS)) {
        // Headings at the end belong to what comes next.
        const lastText = current.findLastIndex(({ kind }) => kind === 'text');
        const headings = lastText === -1 ? [] : current.splice(lastText + 1);
        const last = current.at(-1);
        flush();
        const overlap = last && headings.length === 0 && unit.kind === 'text' && ending(last.text);
        if (last && overlap) {
          current = [{ ...last, text: overlap }];
          repeated = 1;
        }
        current.push(...headings);
      }
      current.push(unit);
    }
  }
  flush();
  return chunks;
}
