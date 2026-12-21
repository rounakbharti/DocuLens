import 'server-only';
import { User } from '@doculens/shared';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { apiUrl } from './api-url';

/** The logged-in user, or null. Asked once per page render. */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const res = await fetch(`${apiUrl()}/auth/me`, {
    headers: { cookie: (await cookies()).toString() },
    cache: 'no-store',
  });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`Could not load the current user (${res.status})`);
  return User.parse(await res.json());
});
