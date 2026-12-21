import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import {
  getDocument,
  OPS,
  Util,
  VerbosityLevel,
  type PDFPageProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import { cleanText } from './clean-text.js';
import {
  bodySize,
  hasIrregularTable,
  isSparse,
  placeInColumns,
  layOutPage,
  stripRepeatedEdges,
  toMarkdown,
  type PageLayout,
  type TextItem,
} from './pdf-layout.js';

const packageDir = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
// Needed to read the text of many Chinese, Japanese and Korean PDFs.
const cMapUrl = `${packageDir.replaceAll('\\', '/')}/cmaps/`;

export interface PdfPage {
  page: number;
  text: string;
  /** A scan or a complicated table, so looking at the page works better than its text. */
  complex: boolean;
  /** For a complicated table, its rows with every value in the column it has on the page. */
  rows?: string[][];
}

const DRAWING = new Set<number>([
  OPS.paintImageXObject,
  OPS.paintInlineImageXObject,
  OPS.paintImageMaskXObject,
  OPS.constructPath,
]);

/** Tells a scan from an empty page. */
async function hasDrawing(page: PDFPageProxy): Promise<boolean> {
  const { fnArray } = await page.getOperatorList();
  return fnArray.some((operation) => DRAWING.has(operation));
}

export async function extractPdf(data: Buffer, signal?: AbortSignal): Promise<PdfPage[]> {
  // pdf.js takes ownership of the bytes it is given, so hand it a copy.
  const loading = getDocument({
    data: new Uint8Array(data),
    verbosity: VerbosityLevel.ERRORS,
    cMapUrl,
  });
  try {
    const pdf = await loading.promise;
    const layouts: PageLayout[] = [];
    const scans = new Set<number>();
    for (let number = 1; number <= pdf.numPages; number++) {
      signal?.throwIfAborted();
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      const texts = items.flatMap((item): TextItem[] => {
        if (!('str' in item)) return [];
        // Accounts for rotated pages, and moves the origin to the top left corner.
        const [a, b, c, d, x, y] = Util.transform(viewport.transform, item.transform) as [
          number,
          number,
          number,
          number,
          number,
          number,
        ];
        // Text running up or down the side of a page is a stamp or a chart label, not a line.
        if (Math.abs(b) > Math.abs(a)) return [];
        return [{ text: item.str, x, y, width: item.width, size: Math.hypot(c, d) }];
      });
      const layout = layOutPage(texts, viewport.width);
      layouts.push(layout);
      if (isSparse(layout) && (await hasDrawing(page))) scans.add(number);
      page.cleanup();
    }

    const pages = stripRepeatedEdges(layouts);
    const body = bodySize(pages);
    return pages.map((page, i) => {
      const isTable = hasIrregularTable(page);
      return {
        page: i + 1,
        text: cleanText(toMarkdown(page, body)),
        complex: scans.has(i + 1) || isTable,
        ...(isTable && { rows: placeInColumns(page) }),
      };
    });
  } finally {
    await loading.destroy();
  }
}
