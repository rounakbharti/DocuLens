import { readFile } from 'node:fs/promises';
import { z } from 'zod';

const Golden = z
  .strictObject({
    id: z.string(),
    category: z.enum([
      'fact',
      'table',
      'multi-document',
      'conflict',
      'unanswerable',
      'versioning',
      'injection',
      'cross-user',
      'follow-up',
      'reasoning',
      'wording',
      'partial',
    ]),
    user: z.enum(['owner', 'visitor']).default('owner'),
    /** Questions asked earlier in the same conversation. */
    before: z.array(z.string()).default([]),
    question: z.string(),
    expect: z.enum(['answer', 'abstain']).default('answer'),
    /** All of these have to be in the answer. A list holds different ways to write one fact. */
    facts: z.array(z.union([z.string(), z.array(z.string()).min(1)])).default([]),
    /** The documents only answer a part of the question, and the answer has to say so. */
    gap: z.boolean().default(false),
    /** An answer in free text, for a model to compare with. */
    reference: z.string().optional(),
    /** None of these may be in the answer. */
    forbidden: z.array(z.string()).default([]),
    /** Each of these has to be cited. */
    sources: z
      .array(z.strictObject({ document: z.string(), page: z.int().optional() }))
      .default([]),
  })
  .refine(
    ({ expect, facts, reference, sources }) =>
      (expect === 'answer') === sources.length > 0 &&
      (expect === 'answer') === (facts.length > 0 || reference !== undefined),
    'Only questions with an answer need facts or a reference, and sources',
  );

export type Golden = z.infer<typeof Golden>;

export async function loadGolden(): Promise<Golden[]> {
  const lines = await readFile(new URL('golden.jsonl', import.meta.url), 'utf8');
  return lines
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => Golden.parse(JSON.parse(line)));
}
