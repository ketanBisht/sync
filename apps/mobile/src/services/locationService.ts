import * as Location from 'expo-location';

export interface GpsReading {
  latitude: number;
  longitude: number;
  source: 'gps' | 'last_known';
}

export async function acquireGpsLocation(): Promise<GpsReading | null> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      return null;
    }

    try {
      const current = await Promise.race([
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
      ]);

      if (current && current.coords) {
        return {
          latitude: Number(current.coords.latitude.toFixed(6)),
          longitude: Number(current.coords.longitude.toFixed(6)),
          source: 'gps',
        };
      }
    } catch {
      // Fall back to last known position
    }

    const lastKnown = await Location.getLastKnownPositionAsync();
    if (lastKnown && lastKnown.coords) {
      return {
        latitude: Number(lastKnown.coords.latitude.toFixed(6)),
        longitude: Number(lastKnown.coords.longitude.toFixed(6)),
        source: 'last_known',
      };
    }

    return null;
  } catch {
    return null;
  }
}
