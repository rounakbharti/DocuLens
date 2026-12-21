import mammoth from 'mammoth';
import TurndownService from 'turndown';
import { UnprocessableFile } from '../unprocessable-file.js';
import { cleanText } from './clean-text.js';
import { markdownTable } from './markdown-table.js';

/** The part of the DOM used below. The project is compiled without browser types. */
interface Element {
  textContent: string | null;
  childNodes: ArrayLike<Element>;
  querySelectorAll(selector: string): ArrayLike<Element>;
  getAttribute(name: string): string | null;
}

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
});
// The text is searched and quoted, not rendered, so backslashes would only get in the way.
turndown.escape = (text) => text;
turndown.remove((node) => node.nodeName === 'IMG');
turndown.addRule('table', {
  filter: 'table',
  replacement(_content, node) {
    // Merged cells keep their place, so that the columns after them stay aligned.
    const rows = Array.from((node as unknown as Element).querySelectorAll('tr'), (row) =>
      Array.from(row.querySelectorAll('td, th')).flatMap((cell) => {
        const paragraphs = Array.from(cell.childNodes, (child) => child.textContent ?? '');
        const span = Number(cell.getAttribute('colspan') ?? 1);
        return [paragraphs.join(' '), ...Array<string>(span - 1).fill('')];
      }),
    );
    return `\n\n${markdownTable(rows)}\n\n`;
  },
});

async function toHtml(data: Buffer): Promise<string> {
  try {
    const { value } = await mammoth.convertToHtml(
      { buffer: data },
      { convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })) },
    );
    return value;
  } catch {
    throw new UnprocessableFile('This Word document is damaged and can’t be read.');
  }
}

export async function extractDocx(data: Buffer): Promise<string> {
  return cleanText(turndown.turndown(await toHtml(data)));
}
