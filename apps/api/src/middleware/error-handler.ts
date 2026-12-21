import type { ApiError } from '@doculens/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { HttpError } from '../lib/http-error.js';
import type { Logger } from '../lib/logger.js';

export const notFoundHandler: RequestHandler = () => {
  throw new HttpError(404, 'not_found', 'Resource not found');
};

function toHttpError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;

  // Express and body-parser errors carry a status. Their messages can quote the request
  // body, so they are replaced with fixed ones.
  const status = err instanceof Error && 'status' in err ? err.status : undefined;
  if (status === 413) {
    return new HttpError(413, 'payload_too_large', 'Request body is too large');
  }
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return new HttpError(status, 'bad_request', 'The request could not be processed');
  }
  return new HttpError(500, 'internal_error', 'Something went wrong');
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err: unknown, _req, res, next) => {
    const httpError = toHttpError(err);
    if (httpError.status >= 500) {
      logger.error({ err }, 'request failed');
    }
    if (res.headersSent) {
      next(err);
      return;
    }
    const { code, message, fields } = httpError;
    const body: ApiError = { error: { code, message, ...(fields && { fields }) } };
    res.status(httpError.status).json(body);
  };
}
