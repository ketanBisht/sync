import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Elevation, Radius, Spacing, Typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

interface HoldSosButtonProps {
  onTrigger: () => void | Promise<void>;
  disabled?: boolean;
  sending?: boolean;
  confirmationText?: string | null;
  holdDurationMs?: number;
}

export function HoldSosButton({
  onTrigger,
  disabled = false,
  sending = false,
  confirmationText = null,
  holdDurationMs = 2000,
}: HoldSosButtonProps) {
  const theme = useTheme();
  const [holding, setHolding] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      animRef.current?.stop();
    };
  }, []);

  const handlePressIn = () => {
    if (disabled || sending) return;
    setHolding(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    progress.setValue(0);
    animRef.current = Animated.timing(progress, {
      toValue: 1,
      duration: holdDurationMs,
      useNativeDriver: false,
    });
    animRef.current.start();

    timerRef.current = setTimeout(() => {
      setHolding(false);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      void onTrigger();
    }, holdDurationMs);
  };

  const handlePressOut = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    animRef.current?.stop();
    progress.setValue(0);
    setHolding(false);
  };

  const progressWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <View style={styles.wrap}>
      <Pressable
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={disabled || sending}
        accessibilityRole="button"
        accessibilityLabel="Press and hold for 2 seconds to send emergency SOS"
        style={[
          styles.button,
          Elevation.md,
          {
            backgroundColor: theme.danger,
            opacity: disabled || sending ? 0.65 : 1,
          },
        ]}>
        <Animated.View
          style={[
            styles.progressFill,
            { width: progressWidth, backgroundColor: 'rgba(255,255,255,0.22)' },
          ]}
        />
        <View style={styles.inner}>
          <View style={styles.ring}>
            <Ionicons name="alert-circle" size={34} color={theme.onDanger} />
          </View>
          <View style={styles.textCol}>
            <Text style={[Typography.title, { color: theme.onDanger }]}>
              {sending ? 'Sending SOS...' : holding ? 'Keep holding...' : 'Hold for SOS'}
            </Text>
            <Text style={[Typography.caption, { color: 'rgba(255,255,255,0.9)' }]}>
              Press and hold 2 seconds to alert nearby nodes
            </Text>
          </View>
        </View>
      </Pressable>

      {confirmationText ? (
        <View style={[styles.confirmBanner, { backgroundColor: theme.successBg }]}>
          <Ionicons name="checkmark-circle" size={18} color={theme.success} />
          <Text style={[Typography.captionBold, { color: theme.success, flex: 1 }]}>
            {confirmationText}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: Spacing.sm,
  },
  button: {
    minHeight: 96,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  progressFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.lg,
    gap: Spacing.lg,
  },
  ring: {
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  confirmBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
  },
});
