import type { Database } from '../db/client.js';
import type { Logger } from '../lib/logger.js';
import { quotaDay } from './quota-day.js';
import type { OnAiCall } from './types.js';

/** Logs every request to an AI service and counts it, for the overview in the settings. */
export function trackUsage(db: Database, logger: Logger): OnAiCall {
  return (call) => {
    logger.info(call, 'ai request');
    db.countAiRequest(quotaDay(), call.service, call.error === 'quota').catch((err: unknown) =>
      logger.warn({ err }, 'could not count an ai request'),
    );
  };
}
