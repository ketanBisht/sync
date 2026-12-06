import type { Resource } from '@sync/shared';
import { getDatabase } from '../database';

export class ResourceRepository {
  async upsertResource(resource: Resource): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `INSERT INTO resources (
         resource_id, provider_id, kind, resource_type, quantity,
         location, available, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(resource_id) DO UPDATE SET
         kind = excluded.kind,
         resource_type = excluded.resource_type,
         quantity = excluded.quantity,
         location = excluded.location,
         available = excluded.available,
         updated_at = excluded.updated_at
       WHERE excluded.updated_at >= resources.updated_at`,
      [
        resource.resourceId,
        resource.providerId,
        resource.kind,
        resource.resourceType,
        resource.quantity,
        resource.location,
        resource.available ? 1 : 0,
        resource.createdAt,
        resource.updatedAt,
      ]
    );
  }

  async getAllResources(): Promise<Resource[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      `SELECT resource_id, provider_id, kind, resource_type, quantity,
              location, available, created_at, updated_at
       FROM resources
       ORDER BY updated_at DESC`
    );
    return rows.map((r) => ({
      resourceId: r.resource_id,
      providerId: r.provider_id,
      kind: r.kind,
      resourceType: r.resource_type,
      quantity: r.quantity,
      location: r.location,
      available: Boolean(r.available),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }
}

export const resourceRepository = new ResourceRepository();
