import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  INCIDENT_LIFECYCLE_STATUSES,
  type HelpRequest,
  type Incident,
  type IncidentStatus,
} from '@sync/shared';
import {
  AppButton,
  CATEGORY_META,
  Card,
  EmptyState,
  ListItem,
  Radius,
  Screen,
  ScreenHeader,
  SectionHeader,
  SeverityBadge,
  Spacing,
  StatusBadge,
  Typography,
  formatRelativeTime,
  useIncidentsWithDelivery,
  useTheme,
} from '@/ui';
import { incidentRepository } from '@/db/repositories/incidentRepository';
import { bleService } from '@/services/bleService';

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export default function IncidentDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const { items } = useIncidentsWithDelivery();

  const [incident, setIncident] = useState<Incident | null>(null);
  const [helpRequests, setHelpRequests] = useState<HelpRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [helpType, setHelpType] = useState('Medical Supplies');
  const [helpNote, setHelpNote] = useState('');

  const loadDetail = useCallback(async () => {
    if (!id) return;
    const [inc, hrs] = await Promise.all([
      incidentRepository.getIncidentById(id),
      incidentRepository.getHelpRequestsForIncident(id),
    ]);
    setIncident(inc);
    setHelpRequests(hrs);
    setLoading(false);
  }, [id]);

  useEffect(() => {
    let mounted = true;
    const run = () => {
      if (mounted) void loadDetail();
    };
    run();
    const unsub = bleService.subscribe(run);
    return () => {
      mounted = false;
      unsub();
    };
  }, [loadDetail]);

  const deliveryEntry = items.find((i) => i.incident.incidentId === id);

  const handleSelectStatus = async (nextStatus: IncidentStatus) => {
    const localDevice = bleService.getLocalDevice();
    if (!incident || !localDevice) return;
    const now = new Date().toISOString();
    const { incident: updated } = await incidentRepository.applyStatusUpdateLww(
      incident.incidentId,
      nextStatus,
      now,
      localDevice.deviceId
    );
    if (updated) {
      setIncident(updated);
      await bleService.broadcastSyncPayload(
        {
          type: 'INCIDENT_STATUS_UPDATE',
          incidentId: updated.incidentId,
          status: nextStatus,
          updatedAt: now,
          updatedBy: localDevice.deviceId,
        },
        'high',
        updated.incidentId
      );
    }
    setStatusModalOpen(false);
  };

  const handleAddHelpRequest = async () => {
    const localDevice = bleService.getLocalDevice();
    if (!incident || !localDevice || !helpNote.trim()) return;
    const now = new Date().toISOString();
    const hr: HelpRequest = {
      helpRequestId: makeUuid(),
      incidentId: incident.incidentId,
      requesterId: localDevice.deviceId,
      helpType: helpType.trim() || 'Assistance',
      urgency: incident.severity,
      description: helpNote.trim(),
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };
    await incidentRepository.upsertHelpRequest(hr);
    await bleService.broadcastSyncPayload(
      { type: 'HELP_REQUEST_UPSERT', helpRequest: hr },
      'high',
      incident.incidentId
    );
    setHelpNote('');
    setHelpModalOpen(false);
    void loadDetail();
  };

  if (loading) {
    return (
      <Screen>
        <ScreenHeader title="Incident" onBack={() => router.back()} />
        <Card>
          <ActivityIndicator size="small" color={theme.primary} />
        </Card>
      </Screen>
    );
  }

  if (!incident) {
    return (
      <Screen>
        <ScreenHeader title="Incident" onBack={() => router.back()} />
        <EmptyState
          icon="alert-circle-outline"
          title="Incident not found"
          description="This report may have been cleared from local storage."
          actionLabel="Back to incidents"
          onAction={() => router.back()}
        />
      </Screen>
    );
  }

  const cat = CATEGORY_META[incident.category] ?? CATEGORY_META.other;
  const currentStepIdx = INCIDENT_LIFECYCLE_STATUSES.indexOf(incident.status);

  return (
    <Screen>
      <ScreenHeader
        title={cat.label}
        subtitle={`Reported ${formatRelativeTime(incident.createdAt)}`}
        onBack={() => router.back()}
      />

      <Card>
        <View style={styles.badgeRow}>
          <SeverityBadge severity={incident.severity} />
          <StatusBadge status={incident.status} />
        </View>
        <Text style={[Typography.body, { color: theme.text }]}>{incident.description}</Text>
      </Card>

      <Card>
        <View style={styles.infoLine}>
          <Ionicons name="location-outline" size={20} color={theme.primary} />
          <Text style={[Typography.body, { color: theme.text, flex: 1 }]}>
            {incident.latitude !== undefined && incident.longitude !== undefined
              ? `${incident.latitude.toFixed(5)}, ${incident.longitude.toFixed(5)}`
              : 'Location unavailable'}
          </Text>
        </View>
        <View style={styles.infoLine}>
          <Ionicons name="paper-plane-outline" size={20} color={theme.primary} />
          <Text style={[Typography.body, { color: theme.text, flex: 1 }]}>
            {deliveryEntry
              ? deliveryEntry.hopCount > 0
                ? `${deliveryEntry.deliveryState} · via ${deliveryEntry.hopCount} ${
                    deliveryEntry.hopCount === 1 ? 'hop' : 'hops'
                  }`
                : deliveryEntry.deliveryState
              : 'Queued'}
          </Text>
        </View>
      </Card>

      <Card>
        <SectionHeader title="Status timeline" />
        <View style={styles.timeline}>
          {INCIDENT_LIFECYCLE_STATUSES.map((st, idx) => {
            const reached = currentStepIdx >= idx;
            return (
              <View key={st} style={styles.timelineRow}>
                <Ionicons
                  name={reached ? 'checkmark-circle' : 'ellipse-outline'}
                  size={20}
                  color={reached ? theme.success : theme.mutedText}
                />
                <Text
                  style={[
                    reached ? Typography.bodyBold : Typography.body,
                    { color: reached ? theme.text : theme.mutedText, textTransform: 'capitalize' },
                  ]}>
                  {st}
                </Text>
              </View>
            );
          })}
        </View>
      </Card>

      <AppButton
        label="Update status"
        icon="sync-outline"
        onPress={() => setStatusModalOpen(true)}
      />

      <View style={styles.sectionWrap}>
        <SectionHeader
          title="Activity & help requests"
          actionLabel="+ Request help"
          onAction={() => setHelpModalOpen(true)}
        />
        {helpRequests.length === 0 ? (
          <EmptyState
            icon="hand-left-outline"
            title="No help requests yet"
            description="Add a specific supply or responder request linked to this incident."
          />
        ) : (
          <View style={styles.listGap}>
            {helpRequests.map((hr) => (
              <ListItem
                key={hr.helpRequestId}
                title={hr.helpType}
                subtitle={hr.description}
                icon="medkit-outline"
              />
            ))}
          </View>
        )}
      </View>

      {/* Update Status Modal */}
      <Modal
        visible={statusModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setStatusModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}>
            <Text style={[Typography.section, { color: theme.text }]}>Update status</Text>
            {INCIDENT_LIFECYCLE_STATUSES.map((st) => (
              <AppButton
                key={st}
                label={st.charAt(0).toUpperCase() + st.slice(1)}
                variant={incident.status === st ? 'primary' : 'secondary'}
                onPress={() => void handleSelectStatus(st)}
              />
            ))}
            <AppButton
              label="Cancel"
              variant="ghost"
              onPress={() => setStatusModalOpen(false)}
            />
          </View>
        </View>
      </Modal>

      {/* Add Help Request Modal */}
      <Modal
        visible={helpModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setHelpModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}>
            <Text style={[Typography.section, { color: theme.text }]}>Request help</Text>
            <TextInput
              style={[
                styles.input,
                Typography.body,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
              ]}
              value={helpType}
              onChangeText={setHelpType}
              placeholder="Type (e.g. Ambulance, Water)"
              placeholderTextColor={theme.mutedText}
            />
            <TextInput
              style={[
                styles.input,
                Typography.body,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
              ]}
              value={helpNote}
              onChangeText={setHelpNote}
              placeholder="Short details..."
              placeholderTextColor={theme.mutedText}
            />
            <View style={styles.modalActions}>
              <AppButton
                label="Cancel"
                variant="secondary"
                onPress={() => setHelpModalOpen(false)}
                style={styles.flexBtn}
              />
              <AppButton
                label="Send"
                onPress={() => void handleAddHelpRequest()}
                style={styles.flexBtn}
              />
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  badgeRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  infoLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  timeline: {
    gap: Spacing.sm,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  sectionWrap: {
    gap: Spacing.sm,
  },
  listGap: {
    gap: Spacing.sm,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: Spacing.xl,
  },
  modalCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
  },
  modalActions: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  flexBtn: {
    flex: 1,
  },
});
