import { z } from 'zod';

/** Today's requests to the AI services, by all users together because they share the quota. */
export const Usage = z.object({
  /** When the count starts again, and with it the free quota. */
  resetsAt: z.iso.datetime(),
  services: z.array(
    z.object({
      /** The name of the service or the model. */
      service: z.string(),
      requests: z.number().int(),
      /** Whether today's quota is used up. */
      usedUp: z.boolean(),
    }),
  ),
});

export type Usage = z.infer<typeof Usage>;
