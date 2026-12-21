import { ApiError } from '@doculens/shared';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/** Sends JSON to the API from the browser. Throws an error whose message can be shown as is. */
export async function apiPost(path: string, body?: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiRequestError('Could not reach the server. Check your connection and try again.');
  }

  const data: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const failure = ApiError.safeParse(data);
    if (!failure.success) throw new ApiRequestError('Something went wrong. Try again.');
    throw new ApiRequestError(failure.data.error.message, failure.data.error.fields);
  }
  return data;
}
