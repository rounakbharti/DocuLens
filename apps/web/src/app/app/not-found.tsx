import Link from 'next/link';
import { primaryButton } from '@/components/button';
import { PageMessage } from '@/components/page-message';

/** For conversations that were deleted or never existed. */
export default function NotFoundPage() {
  return (
    <PageMessage
      title="Not found"
      text="This conversation doesn’t exist. It may have been deleted."
    >
      <Link href="/app/chat" className={primaryButton}>
        Start a new conversation
      </Link>
    </PageMessage>
  );
}
