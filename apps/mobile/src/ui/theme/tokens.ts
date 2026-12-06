import { Platform } from 'react-native';

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  full: 9999,
} as const;

export const Typography = {
  hero: { fontSize: 28, lineHeight: 34, fontWeight: '800' as const },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '800' as const },
  section: { fontSize: 18, lineHeight: 24, fontWeight: '700' as const },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' as const },
  bodyBold: { fontSize: 16, lineHeight: 22, fontWeight: '700' as const },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '500' as const },
  captionBold: { fontSize: 13, lineHeight: 18, fontWeight: '700' as const },
  mono: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontWeight: '600' as const,
  },
} as const;

export const Elevation = {
  none: {},
  sm: Platform.select({
    ios: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.08,
      shadowRadius: 3,
    },
    android: { elevation: 2 },
    default: {},
  }),
  md: Platform.select({
    ios: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.14,
      shadowRadius: 8,
    },
    android: { elevation: 5 },
    default: {},
  }),
} as const;

export interface ThemePalette {
  mode: 'light' | 'dark';
  background: string;
  surface: string;
  surfaceElevated: string;
  text: string;
  mutedText: string;
  border: string;
  primary: string;
  onPrimary: string;
  danger: string;
  onDanger: string;
  success: string;
  successBg: string;
  warning: string;
  warningBg: string;
  info: string;
  infoBg: string;
  severity: {
    critical: { fg: string; bg: string };
    high: { fg: string; bg: string };
    medium: { fg: string; bg: string };
    low: { fg: string; bg: string };
  };
}

export const LightPalette: ThemePalette = {
  mode: 'light',
  background: '#F4F6F9',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  text: '#0F172A',
  mutedText: '#475569',
  border: '#CBD5E1',
  primary: '#0F52BA',
  onPrimary: '#FFFFFF',
  danger: '#B91C1C',
  onDanger: '#FFFFFF',
  success: '#15803D',
  successBg: '#DCFCE7',
  warning: '#B45309',
  warningBg: '#FEF3C7',
  info: '#0369A1',
  infoBg: '#E0F2FE',
  severity: {
    critical: { fg: '#991B1B', bg: '#FEE2E2' },
    high: { fg: '#9A3412', bg: '#FFEDD5' },
    medium: { fg: '#854D0E', bg: '#FEF9C3' },
    low: { fg: '#075985', bg: '#E0F2FE' },
  },
};

export const DarkPalette: ThemePalette = {
  mode: 'dark',
  background: '#0B1120',
  surface: '#151E32',
  surfaceElevated: '#1E293B',
  text: '#F8FAFC',
  mutedText: '#94A3B8',
  border: '#334155',
  primary: '#3B82F6',
  onPrimary: '#FFFFFF',
  danger: '#DC2626',
  onDanger: '#FFFFFF',
  success: '#22C55E',
  successBg: '#14532D',
  warning: '#F59E0B',
  warningBg: '#451A03',
  info: '#38BDF8',
  infoBg: '#0C4A6E',
  severity: {
    critical: { fg: '#FCA5A5', bg: '#450A0A' },
    high: { fg: '#FDBA74', bg: '#431407' },
    medium: { fg: '#FDE047', bg: '#422006' },
    low: { fg: '#7DD3FC', bg: '#082F49' },
  },
};
