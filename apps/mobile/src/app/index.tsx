import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { Incident } from '@sync/shared';
import {
  AppButton,
  Card,
  EmptyState,
  HoldSosButton,
  IncidentCard,
  ListItem,
  Radius,
  Screen,
  ScreenHeader,
  SectionHeader,
  Spacing,
  StatusPill,
  Typography,
  useIncidentsWithDelivery,
  useMeshStatus,
  useTheme,
} from '@/ui';
import { bleService } from '@/services/bleService';
import { incidentRepository } from '@/db/repositories/incidentRepository';
import { acquireGpsLocation } from '@/services/locationService';

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export default function HomeScreen() {
  const theme = useTheme();
  const mesh = useMeshStatus();
  const { items, loading, error, refresh } = useIncidentsWithDelivery();

  const [sosSending, setSosSending] = useState(false);
  const [sosConfirmation, setSosConfirmation] = useState<string | null>(null);

  const [callsignModalVisible, setCallsignModalVisible] = useState(false);
  const [callsignDraft, setCallsignDraft] = useState('');
  const [savingCallsign, setSavingCallsign] = useState(false);

  useEffect(() => {
    if (!bleService.hasRequiredPermissions()) {
      void bleService.requestPermissions();
    }
  }, []);

  const handleTriggerSos = async () => {
    const localDevice = bleService.getLocalDevice();
    if (!localDevice) return;

    setSosSending(true);
    setSosConfirmation(null);
    try {
      const gps = await acquireGpsLocation();
      const now = new Date().toISOString();
      const incident: Incident = {
        incidentId: makeUuid(),
        category: 'medical',
        severity: 'critical',
        description: `Emergency SOS from ${localDevice.deviceName}. Immediate assistance requested.`,
        latitude: gps?.latitude,
        longitude: gps?.longitude,
        createdAt: now,
        updatedAt: now,
        status: 'reported',
        reporterId: localDevice.deviceId,
        updatedBy: localDevice.deviceId,
      };

      await incidentRepository.upsertIncidentLww(incident);
      const res = await bleService.broadcastSyncPayload(
        { type: 'INCIDENT_UPSERT', incident },
        'critical',
        incident.incidentId
      );

      setSosConfirmation(
        res.sentTo > 0
          ? `SOS sent · delivered to ${res.sentTo} ${res.sentTo === 1 ? 'peer' : 'peers'}`
          : 'SOS saved · queued to send when a peer connects'
      );
      void refresh();
    } finally {
      setSosSending(false);
    }
  };

  const handleStartMesh = async () => {
    if (!mesh.hasPermissions) {
      await bleService.requestPermissions();
      return;
    }
    await bleService.startAdvertising();
    await bleService.startScanning();
  };

  const handleOpenCallsign = () => {
    setCallsignDraft(mesh.callsign);
    setCallsignModalVisible(true);
  };

  const handleSaveCallsign = async () => {
    const trimmed = callsignDraft.trim();
    if (!trimmed) return;
    setSavingCallsign(true);
    await bleService.updateLocalDeviceName(trimmed);
    setSavingCallsign(false);
    setCallsignModalVisible(false);
  };

  const recentIncidents = items.slice(0, 3);

  return (
    <Screen>
      <ScreenHeader
        title="SYNC"
        subtitle="Offline emergency coordination"
        rightSlot={
          <StatusPill
            label={mesh.label}
            tone={mesh.tone}
            icon={mesh.connectedCount > 0 ? 'radio' : 'radio-outline'}
          />
        }
      />

      {!mesh.hasPermissions || !mesh.bluetoothEnabled || !mesh.isActive ? (
        <Card>
          <View style={styles.bannerRow}>
            <Ionicons
              name={!mesh.bluetoothEnabled ? 'bluetooth-outline' : 'radio-outline'}
              size={22}
              color={theme.primary}
            />
            <Text style={[Typography.body, { color: theme.text, flex: 1 }]}>
              {!mesh.hasPermissions
                ? 'Allow Bluetooth access so nearby phones can find each other.'
                : !mesh.bluetoothEnabled
                ? 'Turn on Bluetooth in Android settings to connect with nearby people.'
                : 'Start the offline mesh to share alerts with people nearby.'}
            </Text>
          </View>
          {mesh.bluetoothEnabled ? (
            <AppButton
              label={mesh.hasPermissions ? 'Start Offline Mesh' : 'Allow Bluetooth Access'}
              icon="radio"
              onPress={() => void handleStartMesh()}
            />
          ) : null}
        </Card>
      ) : null}

      <HoldSosButton
        onTrigger={handleTriggerSos}
        sending={sosSending}
        confirmationText={sosConfirmation}
      />

      <View style={styles.quickRow}>
        <TouchableOpacity
          onPress={() => router.push('/report-incident' as any)}
          activeOpacity={0.8}
          accessibilityRole="button"
          style={[
            styles.quickCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}>
          <View style={[styles.quickIcon, { backgroundColor: theme.severity.high.bg }]}>
            <Ionicons name="add-circle" size={24} color={theme.severity.high.fg} />
          </View>
          <Text style={[Typography.bodyBold, { color: theme.text }]}>Report Incident</Text>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>
            Share hazard or medical alert
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => router.push('/resources' as any)}
          activeOpacity={0.8}
          accessibilityRole="button"
          style={[
            styles.quickCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}>
          <View style={[styles.quickIcon, { backgroundColor: theme.successBg }]}>
            <Ionicons name="cube" size={24} color={theme.success} />
          </View>
          <Text style={[Typography.bodyBold, { color: theme.text }]}>Resources</Text>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>
            Offer or request supplies
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.sectionWrap}>
        <SectionHeader
          title="Recent incidents"
          actionLabel={items.length > 0 ? 'See all' : undefined}
          onAction={() => router.push('/incidents' as any)}
        />

        {loading ? (
          <Card>
            <ActivityIndicator size="small" color={theme.primary} />
          </Card>
        ) : error ? (
          <EmptyState
            icon="alert-circle-outline"
            title="Couldn't load incidents"
            description={error}
            actionLabel="Try again"
            onAction={() => void refresh()}
          />
        ) : recentIncidents.length === 0 ? (
          <EmptyState
            icon="shield-checkmark-outline"
            title="No incidents reported"
            description="Reports you create or receive from nearby devices will appear here."
          />
        ) : (
          <View style={styles.listGap}>
            {recentIncidents.map((entry) => (
              <IncidentCard
                key={entry.incident.incidentId}
                incident={entry.incident}
                deliveryState={entry.deliveryState}
                hopCount={entry.hopCount}
                onPress={() =>
                  router.push({
                    pathname: '/incident/[id]' as any,
                    params: { id: entry.incident.incidentId },
                  })
                }
              />
            ))}
          </View>
        )}
      </View>

      <View style={styles.sectionWrap}>
        <SectionHeader title="Your callsign" />
        <ListItem
          title={mesh.callsign}
          subtitle="Shown to nearby responders"
          icon="person-circle-outline"
          showChevron
          onPress={handleOpenCallsign}
        />
      </View>

      <Modal
        visible={callsignModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCallsignModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}>
            <Text style={[Typography.section, { color: theme.text }]}>Edit callsign</Text>
            <Text style={[Typography.caption, { color: theme.mutedText }]}>
              Choose a short name others will see when you send alerts.
            </Text>
            <TextInput
              style={[
                styles.input,
                Typography.body,
                {
                  color: theme.text,
                  borderColor: theme.border,
                  backgroundColor: theme.background,
                },
              ]}
              value={callsignDraft}
              onChangeText={setCallsignDraft}
              placeholder="e.g. Medic Team 1"
              placeholderTextColor={theme.mutedText}
              maxLength={24}
              autoFocus
            />
            <View style={styles.modalActions}>
              <AppButton
                label="Cancel"
                variant="secondary"
                onPress={() => setCallsignModalVisible(false)}
                style={styles.flexBtn}
              />
              <AppButton
                label="Save"
                loading={savingCallsign}
                onPress={() => void handleSaveCallsign()}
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
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  quickRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  quickCard: {
    flex: 1,
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.sm,
    minHeight: 120,
  },
  quickIcon: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionWrap: {
    gap: Spacing.sm,
  },
  listGap: {
    gap: Spacing.md,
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
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    minHeight: 48,
  },
  modalActions: {
    flexDirection: 'row',
    gap: Spacing.md,
    marginTop: Spacing.xs,
  },
  flexBtn: {
    flex: 1,
  },
});
