import { getDatabase } from '../database';

export type MeshEventType =
  | 'created'
  | 'sent'
  | 'received'
  | 'relayed'
  | 'duplicate_dropped'
  | 'acked'
  | 'connect'
  | 'disconnect';

export interface MeshEventLog {
  id?: number;
  timestamp: string;
  localNodeId: string;
  peerId: string | null;
  eventType: MeshEventType;
  messageId: string | null;
  hopCount: number | null;
  payloadSize: number | null;
  rssi: number | null;
  batteryLevel: number | null;
}

export interface MeshEvaluationMetrics {
  totalCreatedOrSent: number;
  ackedCount: number;
  deliveryRatio: number;
  relayCount: number;
  duplicatesDropped: number;
  avgLatencyMs: number | null;
}

export class EventLogRepository {
  async logEvent(entry: Omit<MeshEventLog, 'id' | 'timestamp'> & { timestamp?: string }): Promise<void> {
    const db = await getDatabase();
    const ts = entry.timestamp ?? new Date().toISOString();
    await db.runAsync(
      `INSERT INTO mesh_event_logs (
         timestamp, local_node_id, peer_id, event_type, message_id,
         hop_count, payload_size, rssi, battery_level
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ts,
        entry.localNodeId,
        entry.peerId ?? null,
        entry.eventType,
        entry.messageId ?? null,
        entry.hopCount ?? null,
        entry.payloadSize ?? null,
        entry.rssi ?? null,
        entry.batteryLevel ?? null,
      ]
    );
  }

  async getAllEvents(limit: number = 2000): Promise<MeshEventLog[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      `SELECT id, timestamp, local_node_id, peer_id, event_type, message_id,
              hop_count, payload_size, rssi, battery_level
       FROM mesh_event_logs
       ORDER BY id DESC
       LIMIT ?`,
      [limit]
    );
    return rows.map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      localNodeId: r.local_node_id,
      peerId: r.peer_id,
      eventType: r.event_type,
      messageId: r.message_id,
      hopCount: r.hop_count,
      payloadSize: r.payload_size,
      rssi: r.rssi,
      batteryLevel: r.battery_level,
    }));
  }

  async getEvaluationMetrics(): Promise<MeshEvaluationMetrics> {
    const events = await this.getAllEvents(5000);
    let sentCount = 0;
    let ackedCount = 0;
    let relayCount = 0;
    let duplicatesDropped = 0;

    const sentTimestamps = new Map<string, number>();
    const latencies: number[] = [];

    for (const ev of [...events].reverse()) {
      if (ev.eventType === 'sent') {
        sentCount++;
        if (ev.messageId && !sentTimestamps.has(ev.messageId)) {
          sentTimestamps.set(ev.messageId, Date.parse(ev.timestamp));
        }
      } else if (ev.eventType === 'acked') {
        ackedCount++;
        if (ev.messageId && sentTimestamps.has(ev.messageId)) {
          const dt = Date.parse(ev.timestamp) - (sentTimestamps.get(ev.messageId) ?? 0);
          if (dt >= 0) latencies.push(dt);
        }
      } else if (ev.eventType === 'relayed') {
        relayCount++;
      } else if (ev.eventType === 'duplicate_dropped') {
        duplicatesDropped++;
      }
    }

    const avgLatencyMs =
      latencies.length > 0
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : null;

    return {
      totalCreatedOrSent: sentCount,
      ackedCount,
      deliveryRatio: sentCount > 0 ? Number((ackedCount / sentCount).toFixed(2)) : 0,
      relayCount,
      duplicatesDropped,
      avgLatencyMs,
    };
  }

  async exportCsv(): Promise<string> {
    const events = await this.getAllEvents(5000);
    const header =
      'timestamp,local_node_id,peer_id,event_type,message_id,hop_count,payload_size,rssi,battery_level';
    const lines = events.reverse().map((e) =>
      [
        e.timestamp,
        e.localNodeId,
        e.peerId ?? '',
        e.eventType,
        e.messageId ?? '',
        e.hopCount ?? '',
        e.payloadSize ?? '',
        e.rssi ?? '',
        e.batteryLevel ?? '',
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    return [header, ...lines].join('\n');
  }

  async exportJson(): Promise<string> {
    const events = await this.getAllEvents(5000);
    return JSON.stringify(events.reverse(), null, 2);
  }

  async clearAll(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM mesh_event_logs');
  }
}

export const eventLogRepository = new EventLogRepository();
