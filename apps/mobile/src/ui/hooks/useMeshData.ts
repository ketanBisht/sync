import { useCallback, useEffect, useState } from 'react';
import { ChatMessagePayloadSchema, type Incident } from '@sync/shared';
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

export interface ChatBubbleItem {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt: string;
  isMine: boolean;
  deliveryLabel: 'Waiting' | 'Sent' | 'Delivered';
}

export interface MeshSummary {
  tone: StatusPillTone;
  label: string;
  bluetoothEnabled: boolean;
  hasPermissions: boolean;
  isActive: boolean;
  sirenActive: boolean;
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
  let label = 'Offline';

  if (!status.hasRequiredPermissions) {
    tone = 'warning';
    label = 'Allow Bluetooth';
  } else if (!status.bluetoothEnabled) {
    tone = 'danger';
    label = 'Bluetooth is off';
  } else if (status.connectedPeerCount > 0) {
    tone = 'success';
    label = `Connected · ${status.connectedPeerCount} nearby`;
  } else if (isActive) {
    tone = 'info';
    label = nearbyCount > 0 ? `${nearbyCount} nearby` : 'Looking nearby';
  }

  return {
    tone,
    label,
    bluetoothEnabled: status.bluetoothEnabled,
    hasPermissions: status.hasRequiredPermissions,
    isActive,
    sirenActive: status.sirenActive,
    nearbyCount,
    connectedCount: status.connectedPeerCount,
    callsign: status.localDevice?.deviceName || 'Friend',
  };
}

export function useChatMessages() {
  const [messages, setMessages] = useState<ChatBubbleItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const localId = bleService.getLocalDevice()?.deviceId;
    const rawList = await messageRepository.getAllMessages(200);
    const chats: ChatBubbleItem[] = [];

    for (const m of [...rawList].reverse()) {
      try {
        const parsed = ChatMessagePayloadSchema.safeParse(JSON.parse(m.payload));
        if (!parsed.success) continue;
        const deliveryLabel: ChatBubbleItem['deliveryLabel'] =
          m.messageStatus === 'delivered'
            ? 'Delivered'
            : m.messageStatus === 'sent'
            ? 'Sent'
            : 'Waiting';
        chats.push({
          id: m.messageId,
          senderId: m.senderId,
          senderName: parsed.data.senderName,
          text: parsed.data.text,
          createdAt: parsed.data.createdAt,
          isMine: m.senderId === localId,
          deliveryLabel,
        });
      } catch {
        // Ignore non-chat payloads
      }
    }
    setMessages(chats);
    setLoading(false);
  }, []);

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

  return { messages, loading, refresh: load };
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
