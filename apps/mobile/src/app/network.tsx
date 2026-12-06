import React from 'react';
import { Screen, ScreenHeader, AppButton, Card } from '@/ui';
import { router } from 'expo-router';

export default function NetworkScreen() {
  return (
    <Screen>
      <ScreenHeader title="Network" subtitle="Nearby devices and mesh status" />
      <Card>
        <AppButton
          label="Open Developer Tools"
          variant="secondary"
          icon="construct-outline"
          onPress={() => router.push('/diagnostics' as any)}
        />
      </Card>
    </Screen>
  );
}
