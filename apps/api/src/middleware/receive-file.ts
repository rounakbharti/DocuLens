import type { RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import { HttpError } from '../lib/http-error.js';

function toHttpError(err: unknown, maxBytes: number): unknown {
  if (err instanceof Error && err.message === 'Request aborted') {
    return new HttpError(400, 'upload_interrupted', 'The upload was interrupted. Try again.');
  }
  if (!(err instanceof MulterError)) return err;
  if (err.code === 'LIMIT_FILE_SIZE') {
    const megabytes = Math.floor(maxBytes / (1024 * 1024));
    return new HttpError(413, 'file_too_large', `Files can be up to ${megabytes} MB.`);
  }
  return new HttpError(400, 'invalid_upload', 'Send one file in a field called “file”.');
}

/** Reads one file from a multipart form into memory. */
export function receiveFile(maxBytes: number): RequestHandler {
  const receive = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 5, fieldSize: 1024 },
    // Browsers send file names as UTF-8.
    defParamCharset: 'utf8',
  }).single('file');

  return (req, res, next) => {
    receive(req, res, (err: unknown) => {
      if (err) next(toHttpError(err, maxBytes));
      else next();
    });
  };
}
