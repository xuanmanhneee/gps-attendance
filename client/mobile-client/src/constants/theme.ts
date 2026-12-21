import { Platform, useColorScheme } from 'react-native';

/**
 * Dark mode color scheme.
 */
export const COLORS = {
  // Primary
  primary: '#176B45',
  primaryLight: '#E9F4ED',
  primaryDark: '#105236',

  // Status Colors
  success: '#25804F',
  warning: '#F59E0B',
  error: '#EF4444',

  // Neutral
  background: '#0D2418',
  card: '#143B27',
  border: '#2B5239',

  // Text
  text: {
    primary: '#F3FAF5',
    secondary: '#B3C8B8',
  },
};

/**
 * Light mode color scheme
 */
export const COLORS_LIGHT = {
  // Primary
  primary: '#176B45',
  primaryLight: '#E9F4ED',
  primaryDark: '#105236',

  // Status Colors
  success: '#25804F',
  warning: '#F59E0B',
  error: '#EF4444',

  // Neutral
  background: '#F6FAF7',
  card: '#FFFFFF',
  border: '#DDE9E0',

  // Text
  text: {
    primary: '#18382A',
    secondary: '#5D7063',
  },
};

export const colors = {
  primary: COLORS_LIGHT.primary,
  primaryLight: COLORS_LIGHT.primaryLight,
  primaryDark: COLORS_LIGHT.primaryDark,
  success: COLORS_LIGHT.success,
  successLight: '#E9F4ED',
  warning: COLORS_LIGHT.warning,
  warningLight: '#FFF4DB',
  danger: COLORS_LIGHT.error,
  background: COLORS_LIGHT.background,
  surface: COLORS_LIGHT.card,
  border: COLORS_LIGHT.border,
  text: COLORS_LIGHT.text.primary,
  textSecondary: COLORS_LIGHT.text.secondary,
  textMuted: COLORS_LIGHT.text.secondary,
  disabled: '#A6B4AA',
};

export const Colors = {
  light: {
    primary: COLORS_LIGHT.primary,
    text: COLORS_LIGHT.text.primary,
    background: COLORS_LIGHT.background,
    backgroundElement: COLORS_LIGHT.card,
    backgroundSelected: COLORS_LIGHT.primaryLight,
    textSecondary: COLORS_LIGHT.text.secondary,
  },
  dark: {
    primary: '#67AD81',
    text: COLORS.text.primary,
    background: COLORS.background,
    backgroundElement: COLORS.card,
    backgroundSelected: COLORS.border,
    textSecondary: COLORS.text.secondary,
  },
};

/**
 * Hook to get current theme colors
 */
export const useTheme = () => {
  const scheme = useColorScheme();
  return scheme === 'dark' ? COLORS : COLORS_LIGHT;
};

/**
 * Spacing constants
 */
export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
};

/**
 * Border radius constants
 */
export const BorderRadius = {
  sm: 4,
  md: 8,
  lg: 12,
  xl: 16,
  full: 9999,
};

/**
 * Typography constants
 */
export const Typography = {
  fontSizes: {
    xs: 11,
    sm: 12,
    base: 14,
    lg: 16,
    xl: 18,
    '2xl': 20,
    '3xl': 24,
    '4xl': 32,
  },
  fontWeights: {
    normal: '400' as const,
    medium: '500' as const,
    semibold: '600' as const,
    bold: '700' as const,
  },
};

export type ThemeColor = keyof typeof Colors.light;

export const Fonts = Platform.select({
  ios: { sans: 'Be Vietnam Pro', serif: 'ui-serif', rounded: 'ui-rounded', mono: 'monospace' },
  android: { sans: 'Be Vietnam Pro', serif: 'serif', rounded: 'sans-serif', mono: 'monospace' },
  default: { sans: 'Be Vietnam Pro', serif: 'serif', rounded: 'sans-serif', mono: 'monospace' },
  web: {
    sans: '"Be Vietnam Pro", Inter, system-ui, sans-serif',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: '"JetBrains Mono", ui-monospace, monospace',
  },
})!;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
