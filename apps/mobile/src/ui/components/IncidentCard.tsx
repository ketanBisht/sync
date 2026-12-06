import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Incident } from '@sync/shared';
import { Elevation, Radius, Spacing, Typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { StatusBadge } from './StatusBadge';
import { CATEGORY_META, formatRelativeTime } from '../utils/formatters';

export type DeliveryStateLabel = 'Queued' | 'Sent' | 'Relayed' | 'Delivered';

interface IncidentCardProps {
  incident: Incident;
  deliveryState?: DeliveryStateLabel;
  hopCount?: number;
  onPress?: () => void;
}

export function IncidentCard({
  incident,
  deliveryState = 'Queued',
  hopCount = 0,
  onPress,
}: IncidentCardProps) {
  const theme = useTheme();
  const cat = CATEGORY_META[incident.category] ?? CATEGORY_META.other;
  const sevColor = theme.severity[incident.severity].fg;

  const hopLabel =
    hopCount > 0
      ? `${deliveryState} · via ${hopCount} ${hopCount === 1 ? 'hop' : 'hops'}`
      : deliveryState;

  const content = (
    <View
      style={[
        styles.card,
        Elevation.sm,
        { backgroundColor: theme.surface, borderColor: theme.border },
      ]}>
      <View style={[styles.strip, { backgroundColor: sevColor }]} />
      <View style={styles.body}>
        <View style={styles.topRow}>
          <View style={styles.catRow}>
            <Ionicons name={cat.icon} size={18} color={theme.primary} />
            <Text style={[Typography.bodyBold, { color: theme.text }]}>{cat.label}</Text>
          </View>
          <Text style={[Typography.caption, { color: theme.mutedText }]}>
            {formatRelativeTime(incident.updatedAt)}
          </Text>
        </View>

        <Text style={[Typography.body, { color: theme.text }]} numberOfLines={2}>
          {incident.description}
        </Text>

        <View style={styles.bottomRow}>
          <StatusBadge status={incident.status} />
          <View style={styles.deliveryRow}>
            <Ionicons
              name={deliveryState === 'Delivered' ? 'checkmark-done' : 'paper-plane-outline'}
              size={14}
              color={theme.mutedText}
            />
            <Text style={[Typography.caption, { color: theme.mutedText }]}>{hopLabel}</Text>
          </View>
        </View>
      </View>
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.8} accessibilityRole="button">
        {content}
      </TouchableOpacity>
    );
  }
  return content;
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    borderRadius: Radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  strip: {
    width: 6,
  },
  body: {
    flex: 1,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  catRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  deliveryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
});
