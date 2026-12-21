import { randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';

// The library defaults to argon2id. These are the OWASP recommended minimums.
const options = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string) => hash(password, options);

const unknownUserHash = hashPassword(randomBytes(32).toString('hex'));

/**
 * Without a stored hash this still does the work of checking one, so that response times
 * don't reveal which emails have an account.
 */
export async function verifyPassword(storedHash: string | undefined, password: string) {
  const matches = await verify(storedHash ?? (await unknownUserHash), password);
  return storedHash !== undefined && matches;
}
