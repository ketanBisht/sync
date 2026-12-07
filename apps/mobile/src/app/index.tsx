import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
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
  Elevation,
  EmptyState,
  HoldSosButton,
  IncidentCard,
  Radius,
  Screen,
  SectionHeader,
  Spacing,
  Typography,
  useIncidentsWithDelivery,
  useMeshStatus,
  useTheme,
} from '@/ui';
import { bleService, type BleDiscoveredDevice } from '@/services/bleService';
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

  const [devices, setDevices] = useState<BleDiscoveredDevice[]>(() =>
    bleService.getDiscoveredDevices()
  );
  const [sosSending, setSosSending] = useState(false);
  const [sosConfirmation, setSosConfirmation] = useState<string | null>(null);

  const [callsignModalVisible, setCallsignModalVisible] = useState(false);
  const [callsignDraft, setCallsignDraft] = useState('');
  const [savingCallsign, setSavingCallsign] = useState(false);

  useEffect(() => {
    if (!bleService.hasRequiredPermissions()) {
      void bleService.requestPermissions();
    }
    const unsub = bleService.subscribe(() => {
      setDevices(bleService.getDiscoveredDevices());
    });
    return unsub;
  }, []);

  const handleToggleConnection = async () => {
    if (!mesh.hasPermissions) {
      await bleService.requestPermissions();
      return;
    }
    if (mesh.isActive) {
      bleService.stopAdvertising();
      bleService.stopScanning();
    } else {
      await bleService.startAdvertising();
      await bleService.startScanning();
    }
  };

  const handleTriggerSos = async () => {
    const localDevice = bleService.getLocalDevice();
    if (!localDevice) return;

    setSosSending(true);
    setSosConfirmation(null);
    bleService.triggerSosSiren();
    try {
      const gps = await acquireGpsLocation();
      const now = new Date().toISOString();
      const incident: Incident = {
        incidentId: makeUuid(),
        category: 'medical',
        severity: 'critical',
        description: `Emergency SOS from ${localDevice.deviceName}. Immediate help needed.`,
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
          ? `SOS alert & siren sent to ${res.sentTo} ${res.sentTo === 1 ? 'person' : 'people'}`
          : 'SOS saved — will send automatically as soon as someone is nearby'
      );
      void refresh();
    } finally {
      setSosSending(false);
    }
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

  const recentIncidents = items.slice(0, 2);

  return (
    <Screen>
      {/* Greeting Header matching reference style */}
      <View style={styles.greetingRow}>
        <View style={styles.greetingText}>
          <Text style={[Typography.body, { color: theme.mutedText }]}>Hello,</Text>
          <Text style={[Typography.hero, { color: theme.text }]} numberOfLines={1}>
            {mesh.callsign}
          </Text>
        </View>
        <View style={styles.headerIcons}>
          <TouchableOpacity
            onPress={() => router.push('/incidents' as any)}
            accessibilityRole="button"
            accessibilityLabel="View alerts"
            style={[styles.iconCircle, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Ionicons name="notifications-outline" size={22} color={theme.text} />
            {items.length > 0 ? (
              <View style={[styles.alertDot, { backgroundColor: theme.danger }]} />
            ) : null}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleOpenCallsign}
            accessibilityRole="button"
            accessibilityLabel="Edit your name"
            style={[styles.avatarCircle, { backgroundColor: theme.heroSurface }]}>
            <Text style={[Typography.bodyBold, { color: theme.onHeroSurface }]}>
              {mesh.callsign.charAt(0).toUpperCase()}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Stop Siren Banner when SOS siren is active */}
      {mesh.sirenActive ? (
        <TouchableOpacity
          onPress={() => bleService.stopSosSiren()}
          activeOpacity={0.85}
          style={[styles.sirenBanner, { backgroundColor: theme.danger }]}>
          <Ionicons name="volume-high" size={24} color={theme.onDanger} />
          <View style={styles.flex1}>
            <Text style={[Typography.bodyBold, { color: theme.onDanger }]}>
              Emergency Siren Active
            </Text>
            <Text style={[Typography.caption, { color: theme.onDanger }]}>
              Tap here to silence the alert siren
            </Text>
          </View>
          <Ionicons name="close-circle" size={24} color={theme.onDanger} />
        </TouchableOpacity>
      ) : null}

      {/* Glossy Dark Hero Card */}
      <View style={[styles.heroCard, Elevation.md, { backgroundColor: theme.heroSurface }]}>
        <View style={styles.heroTop}>
          <View style={styles.flex1}>
            <Text style={[Typography.caption, { color: theme.heroMutedText }]}>
              OFFLINE CONNECTION
            </Text>
            <Text style={[Typography.title, { color: theme.onHeroSurface }]}>
              {mesh.label}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => void handleToggleConnection()}
            activeOpacity={0.8}
            accessibilityRole="button"
            style={[styles.heroPillBtn, { backgroundColor: theme.onHeroSurface }]}>
            <Text style={[Typography.captionBold, { color: theme.heroSurface }]}>
              {!mesh.hasPermissions
                ? 'Allow'
                : mesh.isActive
                ? 'Pause'
                : 'Turn On'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.heroBarTrack}>
          <View
            style={[
              styles.heroBarFill,
              {
                backgroundColor: mesh.connectedCount > 0 ? theme.success : theme.onHeroSurface,
                width: mesh.connectedCount > 0 ? '100%' : mesh.isActive ? '45%' : '12%',
              },
            ]}
          />
        </View>
        <Text style={[Typography.caption, { color: theme.heroMutedText }]}>
          {!mesh.bluetoothEnabled
            ? 'Turn on Bluetooth in your phone settings to connect.'
            : mesh.connectedCount > 0
            ? 'Chats and alerts share automatically with nearby phones.'
            : 'Works without internet, Wi-Fi, or mobile data.'}
        </Text>
      </View>

      {/* People Nearby Horizontal Strip */}
      <View style={styles.sectionWrap}>
        <SectionHeader
          title="People nearby"
          actionLabel="See all"
          onAction={() => router.push('/network' as any)}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.peopleRow}>
            <TouchableOpacity
              onPress={() => router.push('/network' as any)}
              style={[styles.personAdd, { backgroundColor: theme.surface, borderColor: theme.border }]}
              accessibilityRole="button"
              accessibilityLabel="Find people nearby">
              <Ionicons name="add" size={24} color={theme.text} />
            </TouchableOpacity>

            {devices.map((dev) => (
              <TouchableOpacity
                key={dev.address}
                onPress={() => router.push('/chat' as any)}
                style={styles.personItem}
                accessibilityRole="button">
                <View style={[styles.personAvatar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                  <Text style={[Typography.bodyBold, { color: theme.text }]}>
                    {(dev.name || 'S').charAt(0).toUpperCase()}
                  </Text>
                </View>
                <Text style={[Typography.caption, { color: theme.mutedText }]} numberOfLines={1}>
                  {dev.name || 'Nearby'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
      </View>

      {/* Hold for SOS */}
      <HoldSosButton
        onTrigger={handleTriggerSos}
        sending={sosSending}
        confirmationText={sosConfirmation}
      />

      {/* Bento Quick Grid */}
      <View style={styles.sectionWrap}>
        <SectionHeader title="Quick actions" />
        <View style={styles.bentoGrid}>
          <TouchableOpacity
            onPress={() => router.push('/chat' as any)}
            activeOpacity={0.82}
            style={[styles.bentoDark, Elevation.sm, { backgroundColor: theme.heroSurface }]}>
            <Ionicons name="chatbubbles" size={26} color={theme.onHeroSurface} />
            <Text style={[Typography.bodyBold, { color: theme.onHeroSurface }]}>
              Open Chat
            </Text>
            <Text style={[Typography.caption, { color: theme.heroMutedText }]}>
              Talk with people nearby
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/report-incident' as any)}
            activeOpacity={0.82}
            style={[
              styles.bentoLight,
              Elevation.sm,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}>
            <Ionicons name="warning-outline" size={26} color={theme.danger} />
            <Text style={[Typography.bodyBold, { color: theme.text }]}>Report Alert</Text>
            <Text style={[Typography.caption, { color: theme.mutedText }]}>
              Medical, fire, hazard
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/resources' as any)}
            activeOpacity={0.82}
            style={[
              styles.bentoLight,
              Elevation.sm,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}>
            <Ionicons name="cube-outline" size={26} color={theme.text} />
            <Text style={[Typography.bodyBold, { color: theme.text }]}>Supplies</Text>
            <Text style={[Typography.caption, { color: theme.mutedText }]}>
              Share or ask for items
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/network' as any)}
            activeOpacity={0.82}
            style={[
              styles.bentoLight,
              Elevation.sm,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}>
            <Ionicons name="people-outline" size={26} color={theme.text} />
            <Text style={[Typography.bodyBold, { color: theme.text }]}>Nearby</Text>
            <Text style={[Typography.caption, { color: theme.mutedText }]}>
              Connect &amp; signal
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Recent Updates */}
      <View style={styles.sectionWrap}>
        <SectionHeader
          title="Recent alerts"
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
            title="Could not load alerts"
            description={error}
            actionLabel="Retry"
            onAction={() => void refresh()}
          />
        ) : recentIncidents.length === 0 ? (
          <Card>
            <View style={styles.allClearRow}>
              <View style={[styles.allClearIcon, { backgroundColor: theme.successBg }]}>
                <Ionicons name="checkmark-circle" size={20} color={theme.success} />
              </View>
              <View style={styles.flex1}>
                <Text style={[Typography.bodyBold, { color: theme.text }]}>All clear</Text>
                <Text style={[Typography.caption, { color: theme.mutedText }]}>
                  No active alerts reported nearby
                </Text>
              </View>
            </View>
          </Card>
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
            <Text style={[Typography.section, { color: theme.text }]}>Your name</Text>
            <Text style={[Typography.caption, { color: theme.mutedText }]}>
              People nearby will see this name in Chat and Alerts.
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
              placeholder="e.g. Alex"
              placeholderTextColor={theme.mutedText}
              maxLength={24}
              autoFocus
            />
            <View style={styles.modalActions}>
              <AppButton
                label="Cancel"
                variant="secondary"
                onPress={() => setCallsignModalVisible(false)}
                style={styles.flex1}
              />
              <AppButton
                label="Save"
                loading={savingCallsign}
                onPress={() => void handleSaveCallsign()}
                style={styles.flex1}
              />
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  greetingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.md,
  },
  greetingText: {
    flex: 1,
  },
  headerIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertDot: {
    position: 'absolute',
    top: 11,
    right: 12,
    width: 8,
    height: 8,
    borderRadius: Radius.full,
  },
  allClearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  allClearIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sirenBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.lg,
    borderRadius: Radius.lg,
  },
  heroCard: {
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  heroPillBtn: {
    minHeight: 40,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBarTrack: {
    height: 6,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(255,255,255,0.16)',
    overflow: 'hidden',
  },
  heroBarFill: {
    height: '100%',
    borderRadius: Radius.full,
  },
  sectionWrap: {
    gap: Spacing.sm,
  },
  peopleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
    paddingVertical: Spacing.xs,
  },
  personAdd: {
    width: 52,
    height: 52,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  personItem: {
    alignItems: 'center',
    width: 60,
    gap: Spacing.xs,
  },
  personAvatar: {
    width: 52,
    height: 52,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bentoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  bentoDark: {
    width: '47%',
    flexGrow: 1,
    minHeight: 118,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    justifyContent: 'space-between',
  },
  bentoLight: {
    width: '47%',
    flexGrow: 1,
    minHeight: 118,
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    justifyContent: 'space-between',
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
    borderRadius: Radius.xl,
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
});
