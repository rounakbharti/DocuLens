import { getDocument, PasswordException, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { HttpError } from '../lib/http-error.js';
import { withTimeLimit } from '../lib/time-limit.js';

const TIMEOUT_MS = 15_000;

/** Opens the PDF far enough to count its pages, and rejects files that can't be read. */
export async function countPdfPages(data: Buffer): Promise<number> {
  const loading = getDocument({
    // pdf.js takes ownership of the bytes it is given, so hand it a copy.
    data: new Uint8Array(data),
    verbosity: VerbosityLevel.ERRORS,
  });
  const count = async () => {
    const pdf = await loading.promise;
    await pdf.getPage(1);
    return pdf.numPages;
  };
  try {
    return await withTimeLimit(
      count(),
      TIMEOUT_MS,
      () => new HttpError(422, 'too_complex', 'This PDF takes too long to open.'),
    );
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (err instanceof PasswordException) {
      throw new HttpError(
        422,
        'encrypted_file',
        'This PDF is password-protected. Remove the password and upload it again.',
      );
    }
    throw new HttpError(422, 'corrupt_file', 'This PDF is damaged and can’t be read.');
  } finally {
    await loading.destroy();
  }
}
