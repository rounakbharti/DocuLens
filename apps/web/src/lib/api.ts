import { ApiError } from '@doculens/shared';
import { loadPage } from './load-page';

type ErrorBody = Partial<ApiError['error']>;

/** A failed request. The message can be shown as is. */
export class ApiRequestError extends Error {
  readonly code: string | undefined;
  readonly fields: Record<string, string>;
  readonly documentId: string | undefined;

  constructor({ message, code, fields, documentId }: ErrorBody = {}) {
    super(message ?? 'Something went wrong. Try again.');
    this.name = 'ApiRequestError';
    this.code = code;
    this.fields = fields ?? {};
    this.documentId = documentId;
  }
}

export const errorMessage = (err: unknown) =>
  err instanceof ApiRequestError ? err.message : new ApiRequestError().message;

const unreachable = () =>
  new ApiRequestError({
    message: 'Could not reach the server. Check your connection and try again.',
  });

function parseResponse(status: number, text: string): unknown {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    // Empty responses, and error pages from something in front of the API.
  }
  if (status >= 200 && status < 300) return data;

  const failure = ApiError.safeParse(data);
  const error = new ApiRequestError(failure.data?.error);
  // The session ended while the page was open.
  if (error.code === 'unauthenticated') loadPage('/login');
  throw error;
}

/** Calls the API from the browser. */
export async function apiRequest(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<unknown> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'include',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    text = await res.text();
  } catch {
    throw unreachable();
  }
  return parseResponse(res.status, text);
}

export interface UploadOptions {
  /** Adds a version to this document. */
  documentId?: string | undefined;
  /** Creates a separate document even if one has the same name. */
  asNew?: boolean | undefined;
}

/** Uploads one file. Uses XMLHttpRequest because fetch cannot report upload progress. */
export function uploadFile(
  file: File,
  { documentId, asNew }: UploadOptions,
  onProgress: (percent: number) => void,
): Promise<unknown> {
  const form = new FormData();
  if (documentId) form.append('documentId', documentId);
  if (asNew) form.append('asNew', 'true');
  form.append('file', file);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/documents');
    xhr.upload.onprogress = ({ loaded, total }) => onProgress(Math.round((loaded / total) * 100));
    xhr.onerror = () => reject(unreachable());
    xhr.onload = () => {
      try {
        resolve(parseResponse(xhr.status, xhr.responseText));
      } catch (err) {
        reject(err as Error);
      }
    };
    xhr.send(form);
  });
}
