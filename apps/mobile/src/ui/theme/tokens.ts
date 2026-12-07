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
  sm: 10,
  md: 14,
  lg: 20,
  xl: 24,
  full: 9999,
} as const;

export const Typography = {
  hero: { fontSize: 28, lineHeight: 34, fontWeight: '800' as const, letterSpacing: -0.5 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const, letterSpacing: -0.3 },
  section: { fontSize: 17, lineHeight: 22, fontWeight: '700' as const, letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' as const },
  bodyBold: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '500' as const },
  captionBold: { fontSize: 13, lineHeight: 18, fontWeight: '600' as const },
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
  heroSurface: string;
  onHeroSurface: string;
  heroMutedText: string;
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
  background: '#F5F6FA',
  surface: '#FFFFFF',
  surfaceElevated: '#F8F9FC',
  heroSurface: '#111318',
  onHeroSurface: '#FFFFFF',
  heroMutedText: '#9CA3AF',
  text: '#111318',
  mutedText: '#6B7280',
  border: '#ECEEF2',
  primary: '#111318',
  onPrimary: '#FFFFFF',
  danger: '#DC2626',
  onDanger: '#FFFFFF',
  success: '#16A34A',
  successBg: '#DCFCE7',
  warning: '#D97706',
  warningBg: '#FEF3C7',
  info: '#111318',
  infoBg: '#E5E7EB',
  severity: {
    critical: { fg: '#991B1B', bg: '#FEE2E2' },
    high: { fg: '#9A3412', bg: '#FFEDD5' },
    medium: { fg: '#854D0E', bg: '#FEF9C3' },
    low: { fg: '#374151', bg: '#F3F4F6' },
  },
};

export const DarkPalette: ThemePalette = {
  mode: 'dark',
  background: '#0A0C10',
  surface: '#14171F',
  surfaceElevated: '#1C202B',
  heroSurface: '#1F2430',
  onHeroSurface: '#FFFFFF',
  heroMutedText: '#9CA3AF',
  text: '#F9FAFB',
  mutedText: '#9CA3AF',
  border: '#262B38',
  primary: '#FFFFFF',
  onPrimary: '#111318',
  danger: '#EF4444',
  onDanger: '#FFFFFF',
  success: '#22C55E',
  successBg: '#14532D',
  warning: '#F59E0B',
  warningBg: '#451A03',
  info: '#E5E7EB',
  infoBg: '#262B38',
  severity: {
    critical: { fg: '#FCA5A5', bg: '#450A0A' },
    high: { fg: '#FDBA74', bg: '#431407' },
    medium: { fg: '#FDE047', bg: '#422006' },
    low: { fg: '#D1D5DB', bg: '#1F2937' },
  },
};
