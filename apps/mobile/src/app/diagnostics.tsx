import React, { useEffect, useState } from 'react';
import { Alert, Share, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  AppButton,
  Card,
  EmptyState,
  FilterChips,
  Screen,
  ScreenHeader,
  SectionHeader,
  Spacing,
  StatusPill,
  Typography,
  useTheme,
  type FilterChipOption,
} from '@/ui';
import { bleService, type BleServiceDiagnostics } from '@/services/bleService';
import { messageRepository } from '@/db/repositories/messageRepository';
import {
  eventLogRepository,
  type MeshEvaluationMetrics,
} from '@/db/repositories/eventLogRepository';

type LogFilter = 'all' | 'info' | 'warn' | 'error';

const LOG_FILTER_OPTIONS: readonly FilterChipOption<LogFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'info', label: 'Info' },
  { value: 'warn', label: 'Warn' },
  { value: 'error', label: 'Error' },
];

export default function DiagnosticsScreen() {
  const theme = useTheme();
  const [diag, setDiag] = useState<BleServiceDiagnostics>(() =>
    bleService.getDiagnostics()
  );
  const [metrics, setMetrics] = useState<MeshEvaluationMetrics | null>(null);
  const [filterLevel, setFilterLevel] = useState<LogFilter>('all');

  useEffect(() => {
    let mounted = true;
    const refreshMetrics = () => {
      eventLogRepository.getEvaluationMetrics().then((m) => {
        if (mounted) setMetrics(m);
      });
    };
    refreshMetrics();
    const unsubscribe = bleService.subscribe(() => {
      setDiag(bleService.getDiagnostics());
      refreshMetrics();
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const handleExportCsv = async () => {
    const csv = await eventLogRepository.exportCsv();
    await Share.share({ message: csv, title: 'SYNC Event Logs (CSV)' });
  };

  const handleExportJson = async () => {
    const json = await eventLogRepository.exportJson();
    await Share.share({ message: json, title: 'SYNC Event Logs (JSON)' });
  };

  const handleWipeDatabaseMessages = async () => {
    try {
      await messageRepository.clearAllMessages();
      Alert.alert('Database Reset', 'All messages and receipts cleared from SQLite.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      Alert.alert('Error', msg);
    }
  };

  const filteredLogs = diag.logs.filter(
    (item) => filterLevel === 'all' || item.level === filterLevel
  );

  return (
    <Screen>
      <ScreenHeader
        title="Diagnostics"
        subtitle="Developer tools · BLE metrics & raw logs"
        onBack={() => router.back()}
        rightSlot={<StatusPill label="Developer Only" tone="warning" icon="code-slash" />}
      />

      <View style={styles.metricsGrid}>
        <Card style={styles.metricCard}>
          <Text style={[Typography.title, { color: theme.info }]}>{diag.sentCount}</Text>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>Sent</Text>
        </Card>
        <Card style={styles.metricCard}>
          <Text style={[Typography.title, { color: theme.success }]}>
            {diag.receivedCount}
          </Text>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>Received</Text>
        </Card>
        <Card style={styles.metricCard}>
          <Text style={[Typography.title, { color: theme.primary }]}>
            {diag.relayedCount}
          </Text>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>Relayed</Text>
        </Card>
        <Card style={styles.metricCard}>
          <Text style={[Typography.title, { color: theme.warning }]}>
            {diag.duplicatesRejectedCount}
          </Text>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>Dups Dropped</Text>
        </Card>
        <Card style={styles.metricCard}>
          <Text style={[Typography.title, { color: theme.success }]}>
            {metrics ? `${Math.round(metrics.deliveryRatio * 100)}%` : '0%'}
          </Text>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>Delivery Ratio</Text>
        </Card>
        <Card style={styles.metricCard}>
          <Text style={[Typography.title, { color: theme.text }]}>
            {metrics?.avgLatencyMs !== null && metrics?.avgLatencyMs !== undefined
              ? `${metrics.avgLatencyMs}ms`
              : '—'}
          </Text>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>Avg Latency</Text>
        </Card>
      </View>

      <View style={styles.row}>
        <AppButton
          label="Export CSV"
          variant="secondary"
          icon="download-outline"
          onPress={() => void handleExportCsv()}
          style={styles.flexBtn}
        />
        <AppButton
          label="Export JSON"
          variant="secondary"
          icon="code-download-outline"
          onPress={() => void handleExportJson()}
          style={styles.flexBtn}
        />
      </View>

      <View style={styles.row}>
        <AppButton
          label="Clear Logs"
          variant="secondary"
          onPress={() => bleService.clearLogs()}
          style={styles.flexBtn}
        />
        <AppButton
          label="Wipe SQLite"
          variant="danger"
          onPress={() => void handleWipeDatabaseMessages()}
          style={styles.flexBtn}
        />
      </View>

      <SectionHeader title="Event Log" />
      <FilterChips
        options={LOG_FILTER_OPTIONS}
        value={filterLevel}
        onChange={setFilterLevel}
      />

      {filteredLogs.length === 0 ? (
        <EmptyState
          icon="terminal-outline"
          title="No BLE events"
          description="Events will appear here as BLE scanning, advertising, and transfers run."
        />
      ) : (
        <View style={styles.logList}>
          {filteredLogs.map((item, idx) => (
            <Card key={idx}>
              <View style={styles.logTop}>
                <StatusPill
                  label={item.level.toUpperCase()}
                  tone={
                    item.level === 'error'
                      ? 'danger'
                      : item.level === 'warn'
                      ? 'warning'
                      : 'info'
                  }
                />
                <Text style={[Typography.caption, { color: theme.mutedText }]}>
                  {new Date(item.timestamp).toLocaleTimeString()}
                </Text>
              </View>
              <Text style={[Typography.mono, { color: theme.text }]}>{item.message}</Text>
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  metricCard: {
    width: '48%',
    alignItems: 'center',
    paddingVertical: Spacing.md,
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  flexBtn: {
    flex: 1,
  },
  logList: {
    gap: Spacing.sm,
  },
  logTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
