import { FILE_TYPES, fileExtension, type FileExtension } from '@doculens/shared';
import { HttpError } from '../lib/http-error.js';
import { countPdfPages } from './pdf.js';

export interface InspectedFile {
  mime: string;
  /** Null for formats without pages. */
  pageCount: number | null;
}

const isPdf = (data: Buffer) => data.subarray(0, 1024).includes('%PDF-');

// A .docx is a zip archive, and zip stores the names of its entries uncompressed.
const isDocx = (data: Buffer) =>
  data.subarray(0, 4).equals(Buffer.from('PK\x03\x04')) &&
  data.includes('[Content_Types].xml') &&
  data.includes('word/document.xml');

function decodeText(data: Buffer): string | undefined {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    // Control characters other than whitespace mean the file is not text.
    // eslint-disable-next-line no-control-regex
    return /[\x00-\x08\x0e-\x1f]/.test(text) ? undefined : text;
  } catch {
    return undefined;
  }
}

const mismatch = (message: string) => new HttpError(415, 'type_mismatch', message);
const empty = () => new HttpError(422, 'empty_file', 'This file is empty.');

/** Checks that the content is what the file name says it is, whatever type the browser sent. */
export async function inspectFile(
  filename: string,
  data: Buffer,
  maxPages: number,
): Promise<InspectedFile> {
  const extension: FileExtension | undefined = fileExtension(filename);
  if (!extension) {
    throw new HttpError(415, 'unsupported_type', 'Upload a PDF, DOCX, TXT or MD file.');
  }
  if (data.length === 0) throw empty();
  const mime = FILE_TYPES[extension];

  if (extension === 'pdf') {
    if (!isPdf(data)) throw mismatch('This file is named .pdf but isn’t a PDF.');
    const pageCount = await countPdfPages(data);
    if (pageCount > maxPages) {
      throw new HttpError(422, 'too_many_pages', `PDFs can have up to ${maxPages} pages.`);
    }
    return { mime, pageCount };
  }

  if (extension === 'docx') {
    if (!isDocx(data)) throw mismatch('This file is named .docx but isn’t a Word document.');
    return { mime, pageCount: null };
  }

  const text = isPdf(data) ? undefined : decodeText(data);
  if (text === undefined) {
    throw mismatch(`This file is named .${extension} but isn’t plain text in UTF-8.`);
  }
  if (text.trim() === '') throw empty();
  return { mime, pageCount: null };
}
