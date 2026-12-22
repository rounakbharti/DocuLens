'use client';

import { primaryButton } from './button';
import { PageMessage } from './page-message';

/** For when a page failed to load, most likely because the API can't be reached. */
export function LoadError() {
  return (
    <PageMessage
      title="Something went wrong"
      text="DocuLens could not load this page. That usually passes after a moment."
    >
      <button type="button" onClick={() => window.location.reload()} className={primaryButton}>
        Try again
      </button>
    </PageMessage>
  );
}
