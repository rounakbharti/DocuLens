import { FILE_TYPES } from '@doculens/shared';
import { UnprocessableFile } from '../unprocessable-file.js';
import { cleanText } from './clean-text.js';
import { extractDocx } from './docx.js';
import { extractPdf } from './pdf.js';

export interface ExtractedPage {
  /** Counted from 1. Null for formats without pages. */
  page: number | null;
  /** Markdown. */
  text: string;
  complex: boolean;
}

export async function extractText(
  mime: string,
  data: Buffer,
  signal?: AbortSignal,
): Promise<ExtractedPage[]> {
  if (mime === FILE_TYPES.pdf) {
    const pages = await extractPdf(data, signal);
    if (pages.every(({ text }) => text === '')) {
      throw new UnprocessableFile(
        'This PDF has no text to read. It may be a scan, which isn’t supported yet.',
      );
    }
    return pages;
  }

  const text =
    mime === FILE_TYPES.docx ? await extractDocx(data) : cleanText(data.toString('utf8'));
  if (text === '') throw new UnprocessableFile('This document has no text to read.');
  return [{ page: null, text, complex: false }];
}
