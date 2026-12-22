import type { Metadata } from 'next';
import Link from 'next/link';
import { primaryButton } from '@/components/button';
import { PageMessage } from '@/components/page-message';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFoundPage() {
  return (
    <PageMessage title="Page not found" text="There is nothing at this address.">
      <Link href="/" className={primaryButton}>
        Go to the start page
      </Link>
    </PageMessage>
  );
}
