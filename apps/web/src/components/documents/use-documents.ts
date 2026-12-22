import { DocumentList, type DocumentSummary } from '@doculens/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '@/lib/api';

const POLL_INTERVAL = 2_000;
/** For documents that wait for a new AI quota, which can take hours. */
const SLOW_POLL_INTERVAL = 60_000;

const isInProgress = ({ latestVersion }: DocumentSummary) =>
  latestVersion.status === 'queued' || latestVersion.status === 'processing';
const isWaiting = ({ latestVersion }: DocumentSummary) => latestVersion.waitingUntil !== null;
const versionOf = ({ latestVersion }: DocumentSummary) => latestVersion.id;

/**
 * The document list, kept up to date while any document is being processed. `onDone` is called
 * for each one that becomes ready or fails.
 */
export function useDocuments(
  initial: DocumentSummary[],
  onDone: (document: DocumentSummary) => void,
) {
  const [documents, setDocuments] = useState(initial);
  const latestRequest = useRef(0);
  const known = useRef(initial);

  const refresh = useCallback(async () => {
    const request = ++latestRequest.current;
    const list = DocumentList.parse(await apiRequest('GET', '/documents'));
    // An older, slower response must not bring back a document that was just deleted.
    if (request !== latestRequest.current) return;
    const inProgress = new Set(known.current.filter(isInProgress).map(versionOf));
    known.current = list.documents;
    setDocuments(list.documents);
    for (const document of list.documents) {
      if (inProgress.has(versionOf(document)) && !isInProgress(document)) onDone(document);
    }
  }, [onDone]);

  const inProgress = documents.some(isInProgress);
  const interval = documents.some((document) => isInProgress(document) && !isWaiting(document))
    ? POLL_INTERVAL
    : SLOW_POLL_INTERVAL;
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
      }, interval);
    };
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [inProgress, interval, refresh]);

  return { documents, refresh };
}
