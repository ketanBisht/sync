import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { IncidentStatus } from '@sync/shared';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

const STATUS_META: Record<
  IncidentStatus,
  { label: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  reported: { label: 'Reported', icon: 'flag' },
  acknowledged: { label: 'Acknowledged', icon: 'eye' },
  responding: { label: 'Responding', icon: 'navigate' },
  resolved: { label: 'Resolved', icon: 'checkmark-circle' },
  active: { label: 'Active', icon: 'radio-button-on' },
  cancelled: { label: 'Cancelled', icon: 'close-circle' },
  stale: { label: 'Stale', icon: 'time' },
};

export function StatusBadge({ status }: { status: IncidentStatus }) {
  const theme = useTheme();
  const meta = STATUS_META[status] ?? { label: status, icon: 'ellipse' };

  const palette =
    status === 'resolved'
      ? { fg: theme.success, bg: theme.successBg }
      : status === 'responding' || status === 'acknowledged'
      ? { fg: theme.info, bg: theme.infoBg }
      : status === 'reported' || status === 'active'
      ? { fg: theme.warning, bg: theme.warningBg }
      : { fg: theme.mutedText, bg: theme.surfaceElevated };

  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]}>
      <Ionicons name={meta.icon} size={14} color={palette.fg} />
      <Text style={[Typography.captionBold, { color: palette.fg }]}>{meta.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.sm,
    alignSelf: 'flex-start',
  },
});
