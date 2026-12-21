import { z } from 'zod';

/** Body returned by the API for every failed request. */
export const ApiError = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    /** One message per invalid field, when the request failed validation. */
    fields: z.record(z.string(), z.string()).optional(),
    /** The existing document an upload clashes with. */
    documentId: z.uuid().optional(),
  }),
});

export type ApiError = z.infer<typeof ApiError>;

/** Keeps the first message for each top-level field. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (field !== undefined) fields[String(field)] ??= issue.message;
  }
  return fields;
}
