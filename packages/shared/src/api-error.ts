import { z } from 'zod';

/** Body returned by the API for every failed request. */
export const ApiError = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export type ApiError = z.infer<typeof ApiError>;
