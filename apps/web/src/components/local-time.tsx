'use client';

import { formatDate } from '@/lib/format';
import { useHydrated } from '@/lib/use-hydrated';

/** A time in the visitor's time zone. The server doesn't know it, so it appears in the browser. */
export function LocalTime({ iso }: { iso: string }) {
  const hydrated = useHydrated();
  return <time dateTime={iso}>{hydrated ? formatDate(iso) : '…'}</time>;
}
