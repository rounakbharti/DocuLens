// Google counts requests per day and starts again at midnight in California.
const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const HOUR_MS = 60 * 60 * 1000;

function read(at: Date) {
  const parts = new Map(clock.formatToParts(at).map(({ type, value }) => [type, value]));
  const number = (type: Intl.DateTimeFormatPartTypes) => Number(parts.get(type));
  return {
    day: `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`,
    elapsedMs: ((number('hour') * 60 + number('minute')) * 60 + number('second')) * 1000,
  };
}

/** The day that a request counts towards, such as "2026-12-22". */
export const quotaDay = (now = new Date()): string => read(now).day;

/** When the next such day starts. */
export function nextQuotaDay(now = new Date()): Date {
  const seconds = Math.floor(now.getTime() / 1000) * 1000;
  const midnight = seconds - read(now).elapsedMs + 24 * HOUR_MS;
  // When the clocks change, a day has 23 or 25 hours.
  const { elapsedMs } = read(new Date(midnight));
  return new Date(midnight + (elapsedMs > 12 * HOUR_MS ? 24 * HOUR_MS - elapsedMs : -elapsedMs));
}
