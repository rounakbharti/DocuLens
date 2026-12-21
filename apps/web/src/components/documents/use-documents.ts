import { DocumentList, type DocumentSummary } from '@doculens/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '@/lib/api';

const POLL_INTERVAL = 2000;

const isInProgress = ({ latestVersion }: DocumentSummary) =>
  latestVersion.status === 'queued' || latestVersion.status === 'processing';

/** The document list, kept up to date while any document is being processed. */
export function useDocuments(initial: DocumentSummary[]) {
  const [documents, setDocuments] = useState(initial);
  const latestRequest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latestRequest.current;
    const list = DocumentList.parse(await apiRequest('GET', '/documents'));
    // An older, slower response must not bring back a document that was just deleted.
    if (request === latestRequest.current) setDocuments(list.documents);
  }, []);

  const inProgress = documents.some(isInProgress);
  useEffect(() => {
    if (!inProgress) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const schedule = () => {
      timer = setTimeout(() => {
        // A failed poll is not worth an error message, the next one may work.
        void refresh()
          .catch(() => {})
          .then(() => {
            if (!stopped) schedule();
          });
      }, POLL_INTERVAL);
    };
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [inProgress, refresh]);

  return { documents, refresh };
}
