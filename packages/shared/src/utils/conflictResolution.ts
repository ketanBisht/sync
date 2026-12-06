import type { Incident, IncidentStatus } from '../types/incident';

export const INCIDENT_LIFECYCLE_STATUSES: readonly IncidentStatus[] = [
  'reported',
  'acknowledged',
  'responding',
  'resolved',
] as const;

/**
 * Last-Writer-Wins (LWW) comparison by (timestamp, nodeId).
 * Returns > 0 if candidate A is newer/wins over B, < 0 if B wins, 0 if identical.
 */
export function compareLww(
  aTimestamp: string,
  aNodeId: string,
  bTimestamp: string,
  bNodeId: string
): number {
  const aMs = Date.parse(aTimestamp);
  const bMs = Date.parse(bTimestamp);
  if (aMs !== bMs) {
    return aMs - bMs;
  }
  if (aNodeId === bNodeId) return 0;
  return aNodeId > bNodeId ? 1 : -1;
}

/**
 * Resolves two versions of an Incident using LWW on (updatedAt, updatedBy ?? reporterId).
 */
export function resolveIncidentLww(
  existing: Incident,
  incoming: Incident
): { winner: Incident; changed: boolean } {
  const existingNode = existing.updatedBy ?? existing.reporterId;
  const incomingNode = incoming.updatedBy ?? incoming.reporterId;
  const cmp = compareLww(
    incoming.updatedAt,
    incomingNode,
    existing.updatedAt,
    existingNode
  );
  if (cmp > 0) {
    return { winner: incoming, changed: true };
  }
  return { winner: existing, changed: false };
}

/**
 * Applies a status update delta to an existing Incident using LWW on (updatedAt, updatedBy).
 */
export function applyIncidentStatusUpdateLww(
  existing: Incident,
  status: IncidentStatus,
  updatedAt: string,
  updatedBy: string
): { incident: Incident; changed: boolean } {
  const existingNode = existing.updatedBy ?? existing.reporterId;
  const cmp = compareLww(updatedAt, updatedBy, existing.updatedAt, existingNode);
  if (cmp > 0) {
    return {
      incident: {
        ...existing,
        status,
        updatedAt,
        updatedBy,
      },
      changed: true,
    };
  }
  return { incident: existing, changed: false };
}
