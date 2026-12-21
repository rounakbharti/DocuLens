import { fieldErrors } from '@doculens/shared';
import type { z } from 'zod';
import { HttpError } from './http-error.js';

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new HttpError(
      400,
      'validation_failed',
      'Check the highlighted fields and try again',
      fieldErrors(result.error),
    );
  }
  return result.data;
}
