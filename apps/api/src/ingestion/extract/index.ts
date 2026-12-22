import { FILE_TYPES } from '@doculens/shared';
import { withTimeLimit } from '../../lib/time-limit.js';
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

/** Plenty for 500 pages. Files that take longer were probably made to. */
const TIMEOUT_MS = 3 * 60_000;

/** Reads the text that is stored in a file. The pages of a scanned PDF come back empty. */
export async function extractText(
  mime: string,
  data: Buffer,
  signal: AbortSignal = new AbortController().signal,
): Promise<ExtractedPage[]> {
  const timeout = new AbortController();
  try {
    return await withTimeLimit(
      extract(mime, data, AbortSignal.any([signal, timeout.signal])),
      TIMEOUT_MS,
      () => new UnprocessableFile('This document takes too long to read.'),
    );
  } finally {
    // Stops after the page it is at.
    timeout.abort();
  }
}

async function extract(mime: string, data: Buffer, signal: AbortSignal): Promise<ExtractedPage[]> {
  if (mime === FILE_TYPES.pdf) {
    return extractPdf(data, signal);
  }

  const text =
    mime === FILE_TYPES.docx ? await extractDocx(data) : cleanText(data.toString('utf8'));
  if (text === '') throw new UnprocessableFile('This document has no text to read.');
  return [{ page: null, text, complex: false }];
}
