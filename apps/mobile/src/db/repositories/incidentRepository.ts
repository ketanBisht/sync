import {
  applyIncidentStatusUpdateLww,
  resolveIncidentLww,
  type HelpRequest,
  type Incident,
  type IncidentCategory,
  type IncidentSeverity,
  type IncidentStatus,
} from '@sync/shared';
import { getDatabase } from '../database';

export interface IncidentFilters {
  severity?: IncidentSeverity | 'all';
  category?: IncidentCategory | 'all';
  status?: IncidentStatus | 'all';
}

function mapIncidentRow(r: any): Incident {
  return {
    incidentId: r.incident_id,
    category: r.category,
    severity: r.severity,
    description: r.description,
    latitude: r.latitude ?? undefined,
    longitude: r.longitude ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    status: r.status,
    reporterId: r.reporter_id,
    updatedBy: r.updated_by ?? undefined,
  };
}

export class IncidentRepository {
  async upsertIncidentLww(incoming: Incident): Promise<{ incident: Incident; changed: boolean }> {
    const db = await getDatabase();
    const existing = await this.getIncidentById(incoming.incidentId);

    if (existing) {
      const { winner, changed } = resolveIncidentLww(existing, incoming);
      if (!changed) {
        return { incident: existing, changed: false };
      }
      await db.runAsync(
        `UPDATE incidents
         SET category = ?, severity = ?, description = ?, latitude = ?, longitude = ?,
             updated_at = ?, status = ?, updated_by = ?
         WHERE incident_id = ?`,
        [
          winner.category,
          winner.severity,
          winner.description,
          winner.latitude ?? null,
          winner.longitude ?? null,
          winner.updatedAt,
          winner.status,
          winner.updatedBy ?? winner.reporterId,
          winner.incidentId,
        ]
      );
      return { incident: winner, changed: true };
    }

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO devices (device_id, public_key, device_name, last_seen_at, connection_status)
         VALUES (?, NULL, 'SYNC Peer', ?, 'nearby')
         ON CONFLICT(device_id) DO NOTHING`,
        [incoming.reporterId, incoming.createdAt]
      );

      await db.runAsync(
        `INSERT INTO incidents (
           incident_id, category, severity, description, latitude, longitude,
           created_at, updated_at, status, reporter_id, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          incoming.incidentId,
          incoming.category,
          incoming.severity,
          incoming.description,
          incoming.latitude ?? null,
          incoming.longitude ?? null,
          incoming.createdAt,
          incoming.updatedAt,
          incoming.status,
          incoming.reporterId,
          incoming.updatedBy ?? incoming.reporterId,
        ]
      );
    });

    return { incident: incoming, changed: true };
  }

  async applyStatusUpdateLww(
    incidentId: string,
    status: IncidentStatus,
    updatedAt: string,
    updatedBy: string
  ): Promise<{ incident: Incident | null; changed: boolean }> {
    const existing = await this.getIncidentById(incidentId);
    if (!existing) {
      return { incident: null, changed: false };
    }
    const { incident, changed } = applyIncidentStatusUpdateLww(
      existing,
      status,
      updatedAt,
      updatedBy
    );
    if (!changed) {
      return { incident: existing, changed: false };
    }
    const db = await getDatabase();
    await db.runAsync(
      `UPDATE incidents SET status = ?, updated_at = ?, updated_by = ? WHERE incident_id = ?`,
      [incident.status, incident.updatedAt, incident.updatedBy ?? updatedBy, incidentId]
    );
    return { incident, changed: true };
  }

  async getIncidentById(incidentId: string): Promise<Incident | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<any>(
      `SELECT incident_id, category, severity, description, latitude, longitude,
              created_at, updated_at, status, reporter_id, updated_by
       FROM incidents WHERE incident_id = ? LIMIT 1`,
      [incidentId]
    );
    return row ? mapIncidentRow(row) : null;
  }

  async getIncidents(filters: IncidentFilters = {}): Promise<Incident[]> {
    const db = await getDatabase();
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters.severity && filters.severity !== 'all') {
      conditions.push('severity = ?');
      params.push(filters.severity);
    }
    if (filters.category && filters.category !== 'all') {
      conditions.push('category = ?');
      params.push(filters.category);
    }
    if (filters.status && filters.status !== 'all') {
      conditions.push('status = ?');
      params.push(filters.status);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await db.getAllAsync<any>(
      `SELECT incident_id, category, severity, description, latitude, longitude,
              created_at, updated_at, status, reporter_id, updated_by
       FROM incidents
       ${whereClause}
       ORDER BY updated_at DESC`,
      params
    );
    return rows.map(mapIncidentRow);
  }

  async upsertHelpRequest(hr: HelpRequest): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `INSERT INTO help_requests (
         help_request_id, incident_id, requester_id, help_type, urgency,
         description, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(help_request_id) DO UPDATE SET
         status = excluded.status,
         updated_at = excluded.updated_at,
         description = excluded.description
       WHERE excluded.updated_at >= help_requests.updated_at`,
      [
        hr.helpRequestId,
        hr.incidentId,
        hr.requesterId,
        hr.helpType,
        hr.urgency,
        hr.description,
        hr.status,
        hr.createdAt,
        hr.updatedAt,
      ]
    );
  }

  async getHelpRequestsForIncident(incidentId: string): Promise<HelpRequest[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      `SELECT help_request_id, incident_id, requester_id, help_type, urgency,
              description, status, created_at, updated_at
       FROM help_requests
       WHERE incident_id = ?
       ORDER BY created_at DESC`,
      [incidentId]
    );
    return rows.map((r) => ({
      helpRequestId: r.help_request_id,
      incidentId: r.incident_id,
      requesterId: r.requester_id,
      helpType: r.help_type,
      urgency: r.urgency,
      description: r.description,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }
}

export const incidentRepository = new IncidentRepository();
