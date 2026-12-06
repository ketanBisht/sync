import { describe, test, expect } from '@jest/globals';
import {
  IncidentSchema,
  HelpRequestSchema,
  ResourceSchema,
  SyncPayloadSchema,
  compareLww,
  resolveIncidentLww,
  applyIncidentStatusUpdateLww,
  type Incident,
} from '../index';

function makeIncident(overrides: Partial<Incident> = {}): Incident {
  return {
    incidentId: '550e8400-e29b-41d4-a716-446655440010',
    category: 'medical',
    severity: 'high',
    description: 'Road blocked with injuries',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    status: 'reported',
    reporterId: '550e8400-e29b-41d4-a716-446655440001',
    updatedBy: '550e8400-e29b-41d4-a716-446655440001',
    ...overrides,
  };
}

describe('Phase 2 Schemas & LWW Conflict Resolution', () => {
  test('validates Incident lifecycle statuses, HelpRequest, Resource, and SyncPayload', () => {
    for (const status of ['reported', 'acknowledged', 'responding', 'resolved'] as const) {
      expect(IncidentSchema.safeParse(makeIncident({ status })).success).toBe(true);
    }

    const hr = {
      helpRequestId: '550e8400-e29b-41d4-a716-446655440020',
      incidentId: '550e8400-e29b-41d4-a716-446655440010',
      requesterId: '550e8400-e29b-41d4-a716-446655440001',
      helpType: 'Paramedics',
      urgency: 'critical' as const,
      description: 'Need trauma kit',
      status: 'open' as const,
      createdAt: '2026-12-01T10:01:00.000Z',
      updatedAt: '2026-12-01T10:01:00.000Z',
    };
    expect(HelpRequestSchema.safeParse(hr).success).toBe(true);

    const res = {
      resourceId: '550e8400-e29b-41d4-a716-446655440030',
      providerId: '550e8400-e29b-41d4-a716-446655440002',
      kind: 'offer' as const,
      resourceType: 'Water Bottles',
      quantity: 50,
      location: 'North Gate',
      available: true,
      createdAt: '2026-12-01T10:02:00.000Z',
      updatedAt: '2026-12-01T10:02:00.000Z',
    };
    expect(ResourceSchema.safeParse(res).success).toBe(true);

    expect(
      SyncPayloadSchema.safeParse({ type: 'INCIDENT_UPSERT', incident: makeIncident() }).success
    ).toBe(true);
  });

  test('LWW resolves newer timestamp as winner', () => {
    const older = makeIncident({
      status: 'reported',
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    const newer = makeIncident({
      status: 'responding',
      updatedAt: '2026-12-01T10:05:00.000Z',
      updatedBy: '550e8400-e29b-41d4-a716-446655440003',
    });

    const fwd = resolveIncidentLww(older, newer);
    expect(fwd.changed).toBe(true);
    expect(fwd.winner.status).toBe('responding');

    const rev = resolveIncidentLww(newer, older);
    expect(rev.changed).toBe(false);
    expect(rev.winner.status).toBe('responding');
  });

  test('LWW breaks equal-timestamp ties deterministically by lexicographic nodeId', () => {
    const nodeA = '550e8400-e29b-41d4-a716-446655440001';
    const nodeC = '550e8400-e29b-41d4-a716-446655440003';

    expect(compareLww('2026-12-01T10:00:00.000Z', nodeC, '2026-12-01T10:00:00.000Z', nodeA)).toBeGreaterThan(0);

    const fromA = makeIncident({
      status: 'acknowledged',
      updatedAt: '2026-12-01T10:00:00.000Z',
      updatedBy: nodeA,
    });
    const res = applyIncidentStatusUpdateLww(
      fromA,
      'resolved',
      '2026-12-01T10:00:00.000Z',
      nodeC
    );
    expect(res.changed).toBe(true);
    expect(res.incident.status).toBe('resolved');
  });
});
