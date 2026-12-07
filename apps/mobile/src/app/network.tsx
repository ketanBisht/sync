import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  AppButton,
  Card,
  EmptyState,
  ListItem,
  Screen,
  ScreenHeader,
  SectionHeader,
  SignalBars,
  Spacing,
  StatusPill,
  Typography,
  useMeshStatus,
  useTheme,
} from '@/ui';
import {
  bleService,
  type BleDiscoveredDevice,
  type PeerConnectionInfo,
} from '@/services/bleService';
import { outboxRepository } from '@/db/repositories/outboxRepository';

export default function NetworkScreen() {
  const theme = useTheme();
  const mesh = useMeshStatus();

  const [status, setStatus] = useState(() => bleService.getStatus());
  const [devices, setDevices] = useState<BleDiscoveredDevice[]>(() =>
    bleService.getDiscoveredDevices()
  );
  const [peers, setPeers] = useState<PeerConnectionInfo[]>(() =>
    bleService.getConnectedPeers()
  );
  const [diag, setDiag] = useState(() => bleService.getDiagnostics());
  const [queuedCount, setQueuedCount] = useState(0);

  useEffect(() => {
    let mounted = true;
    const syncState = () => {
      setStatus(bleService.getStatus());
      setDevices(bleService.getDiscoveredDevices());
      setPeers(bleService.getConnectedPeers());
      setDiag(bleService.getDiagnostics());
      void outboxRepository.getPendingCount().then((cnt) => {
        if (mounted) setQueuedCount(cnt);
      });
    };
    syncState();
    const unsub = bleService.subscribe(syncState);
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const connectedAddresses = new Set(peers.map((p) => p.address));

  const handleToggleMesh = async () => {
    if (mesh.isActive) {
      bleService.stopAdvertising();
      bleService.stopScanning();
    } else {
      await bleService.startAdvertising();
      await bleService.startScanning();
    }
  };

  return (
    <Screen>
      <ScreenHeader
        title="Nearby"
        subtitle="Connect and chat with people around you"
        rightSlot={
          <StatusPill
            label={mesh.label}
            tone={mesh.tone}
            icon={mesh.connectedCount > 0 ? 'radio' : 'radio-outline'}
          />
        }
      />

      <Card>
        <View style={styles.toggleRow}>
          <View style={styles.toggleInfo}>
            <Text style={[Typography.bodyBold, { color: theme.text }]}>
              Offline sharing
            </Text>
            <Text style={[Typography.caption, { color: theme.mutedText }]}>
              {mesh.isActive
                ? 'On — finding nearby phones automatically'
                : 'Off — tap Start to connect nearby'}
            </Text>
          </View>
          <AppButton
            label={mesh.isActive ? 'Pause' : 'Start'}
            variant={mesh.isActive ? 'secondary' : 'primary'}
            onPress={() => void handleToggleMesh()}
          />
        </View>
        {status.lastError ? (
          <Text style={[Typography.captionBold, { color: theme.danger }]}>
            {status.lastError}
          </Text>
        ) : null}
      </Card>

      <View style={styles.statsRow}>
        <Card style={styles.statCard}>
          <Text style={[Typography.title, { color: theme.warning }]}>{queuedCount}</Text>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>Waiting</Text>
        </Card>
        <Card style={styles.statCard}>
          <Text style={[Typography.title, { color: theme.info }]}>{diag.relayedCount}</Text>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>Shared</Text>
        </Card>
        <Card style={styles.statCard}>
          <Text style={[Typography.title, { color: theme.success }]}>
            {diag.ackReceivedCount}
          </Text>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>Delivered</Text>
        </Card>
      </View>

      <View style={styles.section}>
        <SectionHeader title={`Nearby phones (${devices.length})`} />
        {devices.length === 0 ? (
          <EmptyState
            icon="bluetooth-outline"
            title="No phones found yet"
            description={
              mesh.isActive
                ? 'Keep Bluetooth on. Phones running SYNC within range will appear here.'
                : 'Start the offline mesh above to search for nearby responders.'
            }
          />
        ) : (
          <View style={styles.listGap}>
            {devices.map((device) => {
              const isConnected = connectedAddresses.has(device.address);
              return (
                <Card key={device.address}>
                  <View style={styles.peerRow}>
                    <View style={styles.peerMain}>
                      <View style={styles.peerNameRow}>
                        <Ionicons
                          name={isConnected ? 'link' : 'phone-portrait-outline'}
                          size={20}
                          color={isConnected ? theme.success : theme.primary}
                        />
                        <Text style={[Typography.bodyBold, { color: theme.text }]}>
                          {device.name || 'SYNC Responder'}
                        </Text>
                      </View>
                      <Text style={[Typography.caption, { color: theme.mutedText }]}>
                        {isConnected ? 'Connected' : 'Nearby'}
                      </Text>
                    </View>

                    <SignalBars rssi={device.rssi} />

                    <AppButton
                      label={isConnected ? 'Disconnect' : 'Connect'}
                      variant={isConnected ? 'secondary' : 'primary'}
                      onPress={() =>
                        isConnected
                          ? bleService.disconnect(device.address)
                          : bleService.connect(device.address)
                      }
                    />
                  </View>
                </Card>
              );
            })}
          </View>
        )}
      </View>

      <View style={styles.section}>
        <SectionHeader title="Advanced" />
        <ListItem
          title="Developer tools"
          subtitle="Diagnostics, raw logs, and CSV/JSON export"
          icon="construct-outline"
          showChevron
          onPress={() => router.push('/diagnostics' as any)}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  toggleInfo: {
    flex: 1,
    gap: 2,
  },
  statsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  statCard: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.sm,
    gap: Spacing.xs,
  },
  section: {
    gap: Spacing.sm,
  },
  listGap: {
    gap: Spacing.md,
  },
  peerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  peerMain: {
    flex: 1,
    gap: 2,
  },
  peerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
});
