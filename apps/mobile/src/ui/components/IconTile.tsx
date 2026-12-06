import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

interface IconTileProps {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  selected: boolean;
  onPress: () => void;
}

export function IconTile({ label, icon, selected, onPress }: IconTileProps) {
  const theme = useTheme();

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[
        styles.tile,
        {
          backgroundColor: selected ? theme.infoBg : theme.surface,
          borderColor: selected ? theme.primary : theme.border,
          borderWidth: selected ? 2 : 1,
        },
      ]}>
      <Ionicons
        name={icon}
        size={24}
        color={selected ? theme.primary : theme.mutedText}
      />
      <Text
        style={[
          Typography.captionBold,
          styles.label,
          { color: selected ? theme.primary : theme.text },
        ]}
        numberOfLines={2}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: '31%',
    minWidth: 96,
    flexGrow: 1,
    minHeight: 84,
    borderRadius: Radius.md,
    padding: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  label: {
    textAlign: 'center',
  },
});
