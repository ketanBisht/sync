import {
  DEFAULT_RELAY_QUEUE_CAP,
  enforceQueueCap,
  purgeExpired,
  type RelayQueueItem,
} from '@sync/shared';
import { getDatabase } from '../database';

export class RelayRepository {
  async hasMessage(messageId: string): Promise<boolean> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ found: number }>(
      'SELECT 1 AS found FROM relay_queue WHERE message_id = ? LIMIT 1',
      [messageId]
    );
    return row !== null && row !== undefined;
  }

  async enqueue(item: RelayQueueItem, maxCap: number = DEFAULT_RELAY_QUEUE_CAP): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT OR IGNORE INTO relay_queue (
         message_id, incident_id, sender_id, recipient_id,
         payload, priority, created_at, expires_at,
         hop_count, max_hops, received_from, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.messageId,
        item.incidentId,
        item.senderId,
        item.recipientId,
        item.payload,
        item.priority,
        item.createdAt,
        item.expiresAt,
        item.hopCount,
        item.maxHops,
        item.receivedFrom,
        now,
      ]
    );

    await this.purgeAndEnforceCap(maxCap);
  }

  async getAllActive(): Promise<RelayQueueItem[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      `SELECT message_id, incident_id, sender_id, recipient_id, payload,
              priority, created_at, expires_at, hop_count, max_hops, received_from
       FROM relay_queue`
    );

    const peerRows = await db.getAllAsync<{ message_id: string; peer_node_id: string }>(
      `SELECT message_id, peer_node_id FROM relay_peer_state`
    );

    const relayedMap = new Map<string, string[]>();
    for (const pr of peerRows) {
      const list = relayedMap.get(pr.message_id) ?? [];
      list.push(pr.peer_node_id);
      relayedMap.set(pr.message_id, list);
    }

    const items: RelayQueueItem[] = rows.map((r) => ({
      messageId: r.message_id,
      incidentId: r.incident_id,
      senderId: r.sender_id,
      recipientId: r.recipient_id,
      payload: r.payload,
      priority: r.priority,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      hopCount: r.hop_count,
      maxHops: r.max_hops,
      receivedFrom: r.received_from,
      relayedToPeers: relayedMap.get(r.message_id) ?? [],
    }));

    const { active, purgedIds } = purgeExpired(items);
    if (purgedIds.length > 0) {
      await this.deleteByIds(purgedIds);
    }
    return active;
  }

  async getKnownMessageIds(): Promise<string[]> {
    const db = await getDatabase();
    const msgRows = await db.getAllAsync<{ message_id: string }>(
      'SELECT message_id FROM messages'
    );
    const relayRows = await db.getAllAsync<{ message_id: string }>(
      'SELECT message_id FROM relay_queue'
    );
    const ids = new Set<string>();
    for (const r of msgRows) ids.add(r.message_id);
    for (const r of relayRows) ids.add(r.message_id);
    return Array.from(ids);
  }

  async markRelayedToPeer(messageId: string, peerNodeId: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT OR IGNORE INTO relay_peer_state (message_id, peer_node_id, relayed_at)
       VALUES (?, ?, ?)`,
      [messageId, peerNodeId, now]
    );
  }

  async getQueueCount(): Promise<number> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM relay_queue'
    );
    return row?.cnt ?? 0;
  }

  async purgeAndEnforceCap(maxCap: number = DEFAULT_RELAY_QUEUE_CAP): Promise<number> {
    const active = await this.getAllActive();
    const { evictedIds } = enforceQueueCap(active, maxCap);
    if (evictedIds.length > 0) {
      await this.deleteByIds(evictedIds);
    }
    return evictedIds.length;
  }

  async deleteByIds(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await getDatabase();
    const placeholders = ids.map(() => '?').join(',');
    await db.runAsync(`DELETE FROM relay_queue WHERE message_id IN (${placeholders})`, ids);
  }

  async clearAll(): Promise<void> {
    const db = await getDatabase();
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM relay_peer_state');
      await db.runAsync('DELETE FROM relay_queue');
    });
  }
}

export const relayRepository = new RelayRepository();
