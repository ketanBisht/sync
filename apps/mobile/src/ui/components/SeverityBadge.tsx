import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { IncidentSeverity } from '@sync/shared';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

const SEVERITY_CONFIG: Record<
  IncidentSeverity,
  { label: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  critical: { label: 'Critical', icon: 'alert-circle' },
  high: { label: 'High', icon: 'warning' },
  medium: { label: 'Medium', icon: 'alert' },
  low: { label: 'Low', icon: 'information-circle' },
};

export function SeverityBadge({ severity }: { severity: IncidentSeverity }) {
  const theme = useTheme();
  const cfg = SEVERITY_CONFIG[severity];
  const colors = theme.severity[severity];

  return (
    <View style={[styles.badge, { backgroundColor: colors.bg }]}>
      <Ionicons name={cfg.icon} size={14} color={colors.fg} />
      <Text style={[Typography.captionBold, { color: colors.fg }]}>{cfg.label}</Text>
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
