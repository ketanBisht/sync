import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { IncidentCategory, IncidentSeverity, IncidentStatus } from '@sync/shared';
import {
  Card,
  Elevation,
  EmptyState,
  FilterChips,
  IncidentCard,
  Radius,
  Screen,
  ScreenHeader,
  Spacing,
  useIncidentsWithDelivery,
  useTheme,
  type FilterChipOption,
} from '@/ui';

const SEVERITY_OPTIONS: readonly FilterChipOption<IncidentSeverity | 'all'>[] = [
  { value: 'all', label: 'All severities' },
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];

const STATUS_OPTIONS: readonly FilterChipOption<IncidentStatus | 'all'>[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'reported', label: 'Reported' },
  { value: 'acknowledged', label: 'Acknowledged' },
  { value: 'responding', label: 'Responding' },
  { value: 'resolved', label: 'Resolved' },
];

const CATEGORY_OPTIONS: readonly FilterChipOption<IncidentCategory | 'all'>[] = [
  { value: 'all', label: 'All types' },
  { value: 'medical', label: 'Medical' },
  { value: 'fire', label: 'Fire' },
  { value: 'flood', label: 'Flood' },
  { value: 'structural_collapse', label: 'Collapse' },
  { value: 'missing_person', label: 'Missing' },
  { value: 'resource_request', label: 'Supplies' },
  { value: 'security', label: 'Security' },
  { value: 'other', label: 'Other' },
];

export default function IncidentsScreen() {
  const theme = useTheme();
  const [severity, setSeverity] = useState<IncidentSeverity | 'all'>('all');
  const [status, setStatus] = useState<IncidentStatus | 'all'>('all');
  const [category, setCategory] = useState<IncidentCategory | 'all'>('all');

  const { items, loading, error, refresh } = useIncidentsWithDelivery({
    severity,
    status,
    category,
  });

  const hasFilters = severity !== 'all' || status !== 'all' || category !== 'all';

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <Screen>
        <ScreenHeader
          title="Incidents"
          subtitle="Reports shared across nearby devices"
        />

        <View style={styles.filters}>
          <FilterChips options={SEVERITY_OPTIONS} value={severity} onChange={setSeverity} />
          <FilterChips options={STATUS_OPTIONS} value={status} onChange={setStatus} />
          <FilterChips options={CATEGORY_OPTIONS} value={category} onChange={setCategory} />
        </View>

        {loading ? (
          <Card>
            <ActivityIndicator size="small" color={theme.primary} />
          </Card>
        ) : error ? (
          <EmptyState
            icon="alert-circle-outline"
            title="Could not load incidents"
            description={error}
            actionLabel="Retry"
            onAction={() => void refresh()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon="document-text-outline"
            title={hasFilters ? 'No matching incidents' : 'No incidents yet'}
            description={
              hasFilters
                ? 'Try clearing one of your filters to see other reports.'
                : 'Tap the + button below to report an emergency or hazard.'
            }
            actionLabel={hasFilters ? 'Clear filters' : 'Report incident'}
            onAction={() => {
              if (hasFilters) {
                setSeverity('all');
                setStatus('all');
                setCategory('all');
              } else {
                router.push('/report-incident' as any);
              }
            }}
          />
        ) : (
          <View style={styles.list}>
            {items.map((entry) => (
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
      </Screen>

      <TouchableOpacity
        onPress={() => router.push('/report-incident' as any)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Report new incident"
        style={[styles.fab, Elevation.md, { backgroundColor: theme.danger }]}>
        <Ionicons name="add" size={28} color={theme.onDanger} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  filters: {
    gap: Spacing.xs,
  },
  list: {
    gap: Spacing.md,
  },
  fab: {
    position: 'absolute',
    right: Spacing.lg,
    bottom: Spacing.xl,
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
