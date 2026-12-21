import { HttpError } from '../lib/http-error.js';
import type { Tx } from './client.js';
import { users } from './schema.js';

/**
 * Makes transactions of the same user that call this take turns. Used where one could otherwise
 * miss what another is about to save, such as a quote from a document that is being deleted.
 */
export async function lockUser(tx: Tx): Promise<void> {
  const [user] = await tx.select({ id: users.id }).from(users).for('no key update');
  // The account was deleted after the session was checked.
  if (!user) throw new HttpError(401, 'unauthenticated', 'Log in to continue');
}
