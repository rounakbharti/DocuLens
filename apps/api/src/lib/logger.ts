import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DrizzleQueryError } from 'drizzle-orm';
import { stdout } from 'node:process';
import { multistream, pino, type DestinationStream, type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import roll from 'pino-roll';

export type { Logger };

// Errors can carry request data in extra properties (body-parser attaches the raw body),
// so only these fields are ever written.
function serializeError(err: Error) {
  // The message and stack of a failed query include its parameters, so log the cause instead.
  if (err instanceof DrizzleQueryError) {
    const { name, message, stack } = err.cause ?? new Error('Query failed');
    return { type: name, message, stack, query: err.query };
  }
  return { type: err.name, message: err.message, stack: err.stack };
}

export function createLogger(level: string, destination?: DestinationStream): Logger {
  return pino({ level, serializers: { err: serializeError } }, destination);
}

/** Writes to the console and to files, of which only the newest are kept. */
export async function consoleAndFiles(file: string): Promise<DestinationStream> {
  const files = await roll({
    file,
    size: '5m',
    limit: { count: 4, removeOtherLogFiles: true },
    mkdir: true,
    sync: true,
  });
  return multistream([
    { level: 'trace', stream: stdout },
    { level: 'trace', stream: files },
  ]);
}

/**
 * Logs method, path and status. Bodies, headers and query strings stay out of the logs. Every
 * request gets an id, which is in the response and in everything logged with `req.log`.
 */
export function requestLogger(logger: Logger) {
  return pinoHttp({
    logger,
    wrapSerializers: false,
    // Not taken from the request, because anything could be in there.
    genReqId: (_req, res) => {
      const id = randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    serializers: {
      req: (req: IncomingMessage & { originalUrl?: string }) => ({
        id: req.id,
        method: req.method,
        path: (req.originalUrl ?? req.url)?.split('?')[0],
      }),
      res: (res: ServerResponse) => ({ status: res.statusCode }),
      err: serializeError,
    },
  });
}
