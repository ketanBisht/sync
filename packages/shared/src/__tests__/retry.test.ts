import { describe, test, expect } from '@jest/globals';
import { computeBackoffMs, isRetryDue } from '../index';

describe('Retry & Exponential Backoff (Phase 3)', () => {
  test('computes exponential backoff with cap', () => {
    expect(computeBackoffMs(0, 2000, 30_000)).toBe(2000);
    expect(computeBackoffMs(1, 2000, 30_000)).toBe(4000);
    expect(computeBackoffMs(2, 2000, 30_000)).toBe(8000);
    expect(computeBackoffMs(3, 2000, 30_000)).toBe(16_000);
    expect(computeBackoffMs(4, 2000, 30_000)).toBe(30_000);
    expect(computeBackoffMs(10, 2000, 30_000)).toBe(30_000);
  });

  test('checks retry due timestamps accurately', () => {
    const now = 1_700_000_000_000;
    expect(isRetryDue(null, now)).toBe(true);
    expect(isRetryDue(new Date(now - 1000).toISOString(), now)).toBe(true);
    expect(isRetryDue(new Date(now + 5000).toISOString(), now)).toBe(false);
  });
});
