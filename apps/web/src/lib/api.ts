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

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Empty responses, and error pages from something in front of the API.
    return undefined;
  }
}

/** The error to throw for the body of a failed response. */
export function apiFailure(text: string): ApiRequestError {
  const error = new ApiRequestError(ApiError.safeParse(parseJson(text)).data?.error);
  // The session ended while the page was open.
  if (error.code === 'unauthenticated') loadPage('/login');
  return error;
}

function parseResponse(status: number, text: string): unknown {
  if (status >= 200 && status < 300) return parseJson(text);
  throw apiFailure(text);
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/** Sends a request from the browser and leaves the response to the caller. */
export async function apiFetch(
  method: Method,
  path: string,
  { body, signal }: { body?: unknown; signal?: AbortSignal } = {},
): Promise<Response> {
  try {
    return await fetch(`/api${path}`, {
      method,
      credentials: 'include',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch {
    throw unreachable();
  }
}

/** Calls the API from the browser and returns the JSON it responds with. */
export async function apiRequest(method: Method, path: string, body?: unknown): Promise<unknown> {
  const res = await apiFetch(method, path, { body });
  let text: string;
  try {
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
