import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/useTheme';

/**
 * Converts raw BLE RSSI (dBm) into 1-4 human-friendly signal bars.
 */
export function rssiToBars(rssi: number): 1 | 2 | 3 | 4 {
  if (rssi >= -60) return 4;
  if (rssi >= -72) return 3;
  if (rssi >= -84) return 2;
  return 1;
}

export function SignalBars({ rssi }: { rssi: number }) {
  const theme = useTheme();
  const activeBars = rssiToBars(rssi);
  const heights = [6, 10, 14, 18];

  return (
    <View style={styles.row} accessibilityLabel={`Signal strength ${activeBars} of 4 bars`}>
      {heights.map((h, idx) => {
        const active = idx < activeBars;
        return (
          <View
            key={idx}
            style={[
              styles.bar,
              {
                height: h,
                backgroundColor: active ? theme.success : theme.border,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    height: 18,
  },
  bar: {
    width: 4,
    borderRadius: 2,
  },
});
