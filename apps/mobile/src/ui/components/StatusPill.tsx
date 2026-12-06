import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

export type StatusPillTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

interface StatusPillProps {
  label: string;
  tone?: StatusPillTone;
  icon?: keyof typeof Ionicons.glyphMap;
}

export function StatusPill({ label, tone = 'neutral', icon }: StatusPillProps) {
  const theme = useTheme();

  const colors =
    tone === 'success'
      ? { fg: theme.success, bg: theme.successBg }
      : tone === 'warning'
      ? { fg: theme.warning, bg: theme.warningBg }
      : tone === 'danger'
      ? { fg: theme.danger, bg: theme.severity.critical.bg }
      : tone === 'info'
      ? { fg: theme.info, bg: theme.infoBg }
      : { fg: theme.mutedText, bg: theme.surfaceElevated };

  return (
    <View style={[styles.pill, { backgroundColor: colors.bg, borderColor: theme.border }]}>
      {icon ? <Ionicons name={icon} size={16} color={colors.fg} /> : null}
      <Text style={[Typography.captionBold, { color: colors.fg }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
});
