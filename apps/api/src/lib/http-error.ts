import type { ApiError } from '@doculens/shared';

/** An error whose message is safe to show to the client. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Pick<ApiError['error'], 'fields' | 'documentId'> = {},
  ) {
    super(message);
    this.name = 'HttpError';
  }
}
