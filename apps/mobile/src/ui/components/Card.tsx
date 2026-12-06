import React from 'react';
import { StyleSheet, TouchableOpacity, View, type ViewStyle } from 'react-native';
import { Elevation, Radius, Spacing } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

interface CardProps {
  children: React.ReactNode;
  onPress?: () => void;
  style?: ViewStyle;
  elevated?: boolean;
}

export function Card({ children, onPress, style, elevated = false }: CardProps) {
  const theme = useTheme();
  const baseStyle: ViewStyle[] = [
    styles.card,
    {
      backgroundColor: elevated ? theme.surfaceElevated : theme.surface,
      borderColor: theme.border,
    },
    elevated ? Elevation.md : Elevation.sm,
    ...(style ? [style] : []),
  ];

  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={baseStyle}>
        {children}
      </TouchableOpacity>
    );
  }

  return <View style={baseStyle}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
});
