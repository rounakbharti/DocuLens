import { fieldErrors } from '@doculens/shared';
import type { z } from 'zod';
import { HttpError } from './http-error.js';

/** Parses a request body, or responds with 400 and one message per invalid field. */
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new HttpError(400, 'validation_failed', 'Check the highlighted fields and try again', {
      fields: fieldErrors(result.error),
    });
  }
  return result.data;
}
