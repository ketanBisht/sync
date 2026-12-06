import { useCallback, useEffect, useState } from 'react';
import type { Incident } from '@sync/shared';
import { bleService } from '@/services/bleService';
import { incidentRepository, type IncidentFilters } from '@/db/repositories/incidentRepository';
import { messageRepository } from '@/db/repositories/messageRepository';
import { relayRepository } from '@/db/repositories/relayRepository';
import type { DeliveryStateLabel } from '../components/IncidentCard';
import type { StatusPillTone } from '../components/StatusPill';

export interface IncidentWithDelivery {
  incident: Incident;
  deliveryState: DeliveryStateLabel;
  hopCount: number;
}

export interface MeshSummary {
  tone: StatusPillTone;
  label: string;
  bluetoothEnabled: boolean;
  hasPermissions: boolean;
  isActive: boolean;
  nearbyCount: number;
  connectedCount: number;
  callsign: string;
}

export function useMeshStatus(): MeshSummary {
  const [status, setStatus] = useState(() => bleService.getStatus());

  useEffect(() => {
    bleService.refreshBluetoothStatus();
    const unsub = bleService.subscribe(() => {
      setStatus(bleService.getStatus());
    });
    return unsub;
  }, []);

  const nearbyCount = Math.max(status.discoveredCount, status.connectedPeerCount);
  const isActive = status.isAdvertising || status.isScanning;

  let tone: StatusPillTone = 'neutral';
  let label = 'Mesh paused';

  if (!status.hasRequiredPermissions) {
    tone = 'warning';
    label = 'Bluetooth permission needed';
  } else if (!status.bluetoothEnabled) {
    tone = 'danger';
    label = 'Bluetooth is off';
  } else if (status.connectedPeerCount > 0) {
    tone = 'success';
    label = `Mesh active · ${status.connectedPeerCount} connected`;
  } else if (isActive) {
    tone = 'info';
    label =
      nearbyCount > 0
        ? `Mesh active · ${nearbyCount} nearby`
        : 'Mesh active · Searching nearby';
  }

  return {
    tone,
    label,
    bluetoothEnabled: status.bluetoothEnabled,
    hasPermissions: status.hasRequiredPermissions,
    isActive,
    nearbyCount,
    connectedCount: status.connectedPeerCount,
    callsign: status.localDevice?.deviceName || 'SYNC Unit',
  };
}

export function useIncidentsWithDelivery(filters: IncidentFilters = {}) {
  const [items, setItems] = useState<IncidentWithDelivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const severity = filters.severity ?? 'all';
  const category = filters.category ?? 'all';
  const status = filters.status ?? 'all';

  const load = useCallback(async () => {
    try {
      const [incidents, messages, relayItems] = await Promise.all([
        incidentRepository.getIncidents({ severity, category, status }),
        messageRepository.getAllMessages(200),
        relayRepository.getAllActive(),
      ]);

      const msgByIncident = new Map<string, { status: string; hops: number }>();
      for (const m of messages) {
        if (!m.incidentId) continue;
        const prev = msgByIncident.get(m.incidentId);
        if (!prev || m.hopCount >= prev.hops) {
          msgByIncident.set(m.incidentId, { status: m.messageStatus, hops: m.hopCount });
        }
      }

      const relayedIncidentIds = new Set<string>();
      for (const r of relayItems) {
        if (r.incidentId && r.relayedToPeers.length > 0) {
          relayedIncidentIds.add(r.incidentId);
        }
      }

      const enriched: IncidentWithDelivery[] = incidents.map((incident) => {
        const msgInfo = msgByIncident.get(incident.incidentId);
        let deliveryState: DeliveryStateLabel = 'Queued';
        if (msgInfo?.status === 'delivered') {
          deliveryState = 'Delivered';
        } else if (relayedIncidentIds.has(incident.incidentId) || (msgInfo?.hops ?? 0) > 0) {
          deliveryState = 'Relayed';
        } else if (msgInfo?.status === 'sent') {
          deliveryState = 'Sent';
        }
        return {
          incident,
          deliveryState,
          hopCount: msgInfo?.hops ?? 0,
        };
      });

      setItems(enriched);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load incidents');
    } finally {
      setLoading(false);
    }
  }, [severity, category, status]);

  useEffect(() => {
    let mounted = true;
    const run = () => {
      if (mounted) void load();
    };
    run();
    const unsub = bleService.subscribe(run);
    return () => {
      mounted = false;
      unsub();
    };
  }, [load]);

  return { items, loading, error, refresh: load };
}
