import { computeBackoffMs, isRetryDue } from '@sync/shared';
import { getDatabase } from '../database';

export interface OutboxEntry {
  queueId: string;
  entityType: string;
  entityId: string;
  payload: string;
  status: string;
  createdAt: string;
  lastAttemptAt: string | null;
  attemptCount: number;
  nextRetryAt: string | null;
  lastError: string | null;
}

const MAX_OUTBOX_ATTEMPTS = 6;

export class OutboxRepository {
  async enqueue(
    queueId: string,
    entityType: string,
    entityId: string,
    payloadJson: string
  ): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT OR IGNORE INTO sync_queue (
         queue_id, entity_type, entity_id, payload, status, created_at, attempt_count
       ) VALUES (?, ?, ?, ?, 'pending', ?, 0)`,
      [queueId, entityType, entityId, payloadJson, now]
    );
  }

  async getDueItems(nowMs: number = Date.now()): Promise<OutboxEntry[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      `SELECT queue_id, entity_type, entity_id, payload, status, created_at,
              last_attempt_at, attempt_count, next_retry_at, last_error
       FROM sync_queue
       WHERE status IN ('pending', 'retrying')
       ORDER BY created_at ASC`
    );

    const mapped: OutboxEntry[] = rows.map((r) => ({
      queueId: r.queue_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      payload: r.payload,
      status: r.status,
      createdAt: r.created_at,
      lastAttemptAt: r.last_attempt_at,
      attemptCount: r.attempt_count,
      nextRetryAt: r.next_retry_at,
      lastError: r.last_error,
    }));

    return mapped.filter((entry) => isRetryDue(entry.nextRetryAt, nowMs));
  }

  async getPendingCount(): Promise<number> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM sync_queue WHERE status IN ('pending', 'retrying')`
    );
    return row?.cnt ?? 0;
  }

  async markCompleted(queueId: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    await db.runAsync(
      `UPDATE sync_queue SET status = 'completed', last_attempt_at = ?, last_error = NULL WHERE queue_id = ?`,
      [now, queueId]
    );
  }

  async markAttemptFailed(queueId: string, currentAttempts: number, errorMsg: string): Promise<void> {
    const db = await getDatabase();
    const nextAttempt = currentAttempts + 1;
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();

    if (nextAttempt >= MAX_OUTBOX_ATTEMPTS) {
      await db.runAsync(
        `UPDATE sync_queue
         SET status = 'failed', attempt_count = ?, last_attempt_at = ?, last_error = ?
         WHERE queue_id = ?`,
        [nextAttempt, now, errorMsg, queueId]
      );
      return;
    }

    const backoffMs = computeBackoffMs(nextAttempt - 1, 2000, 60_000);
    const nextRetryAt = new Date(nowMs + backoffMs).toISOString();
    await db.runAsync(
      `UPDATE sync_queue
       SET status = 'retrying', attempt_count = ?, last_attempt_at = ?, next_retry_at = ?, last_error = ?
       WHERE queue_id = ?`,
      [nextAttempt, now, nextRetryAt, errorMsg, queueId]
    );
  }
}

export const outboxRepository = new OutboxRepository();
