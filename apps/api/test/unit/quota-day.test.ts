import { describe, expect, it } from 'vitest';
import { nextQuotaDay, quotaDay } from '../../src/ai/quota-day.js';

const next = (iso: string) => nextQuotaDay(new Date(iso)).toISOString();

describe('the day of a quota', () => {
  it('starts at midnight in California, in winter and in summer', () => {
    expect(quotaDay(new Date('2026-12-22T07:59:59Z'))).toBe('2026-12-21');
    expect(quotaDay(new Date('2026-12-22T08:00:00Z'))).toBe('2026-12-22');
    expect(next('2026-12-22T02:29:43.500Z')).toBe('2026-12-22T08:00:00.000Z');
    expect(next('2026-12-22T08:00:00Z')).toBe('2026-12-23T08:00:00.000Z');
    expect(next('2026-07-01T12:00:00Z')).toBe('2026-07-02T07:00:00.000Z');
  });

  it('is right on the days when the clocks change', () => {
    expect(next('2026-03-08T09:00:00Z')).toBe('2026-03-09T07:00:00.000Z');
    expect(next('2026-11-01T08:00:00Z')).toBe('2026-11-02T08:00:00.000Z');
  });
});
