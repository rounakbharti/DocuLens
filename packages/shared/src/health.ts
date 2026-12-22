import { z } from 'zod';

export const HealthResponse = z.object({
  /** "unavailable" when the API runs but can't reach its database. */
  status: z.enum(['ok', 'unavailable']),
});

export type HealthResponse = z.infer<typeof HealthResponse>;
