/**
 * Computes exponential backoff delay in milliseconds with optional cap.
 */
export function computeBackoffMs(
  attemptCount: number,
  baseDelayMs: number = 2000,
  maxDelayMs: number = 60_000
): number {
  const safeAttempt = Math.max(0, attemptCount);
  const delay = baseDelayMs * Math.pow(2, safeAttempt);
  return Math.min(delay, maxDelayMs);
}

/**
 * Returns true if an item is eligible for retry at `nowMs`.
 */
export function isRetryDue(nextRetryAt: string | null | undefined, nowMs: number = Date.now()): boolean {
  if (!nextRetryAt) return true;
  const retryMs = Date.parse(nextRetryAt);
  if (Number.isNaN(retryMs)) return true;
  return nowMs >= retryMs;
}
