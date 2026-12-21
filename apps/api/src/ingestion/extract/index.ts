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
  /** A page of a PDF that should be looked at, because its text alone says too little. */
  complex: boolean;
  /** The rows of its tables with every value in the column it has on the page. */
  rows?: string[][];
}

/** Reads the text that is stored in a file. The pages of a scanned PDF come back empty. */
export async function extractText(
  mime: string,
  data: Buffer,
  signal?: AbortSignal,
): Promise<ExtractedPage[]> {
  if (mime === FILE_TYPES.pdf) {
    return extractPdf(data, signal);
  }

  const text =
    mime === FILE_TYPES.docx ? await extractDocx(data) : cleanText(data.toString('utf8'));
  if (text === '') throw new UnprocessableFile('This document has no text to read.');
  return [{ page: null, text, complex: false }];
}
