import { useColorScheme } from 'react-native';
import { DarkPalette, LightPalette, type ThemePalette } from './tokens';

export function useTheme(): ThemePalette {
  const scheme = useColorScheme();
  return scheme === 'dark' ? DarkPalette : LightPalette;
}
