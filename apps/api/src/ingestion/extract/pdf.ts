import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { getDocument, Util, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { cleanText } from './clean-text.js';
import {
  bodySize,
  isComplex,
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
  /** Has a table or hardly any text, so reading it visually would work better. */
  complex: boolean;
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
      layouts.push(layOutPage(texts, viewport.width));
      page.cleanup();
    }

    const pages = stripRepeatedEdges(layouts);
    const body = bodySize(pages);
    return pages.map((page, i) => ({
      page: i + 1,
      text: cleanText(toMarkdown(page, body)),
      complex: isComplex(page),
    }));
  } finally {
    await loading.destroy();
  }
}
