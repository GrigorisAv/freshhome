/**
 * FreshHome design tokens (v2, "fresh green") — see docs/DESIGN_SYSTEM.md.
 * Based on the brand brief (#16A34A / #14532D / #DCFCE7 / #F7F8F5 …), adjusted where
 * the brief's values failed WCAG AA (contrast ratios recorded in DESIGN_SYSTEM.md):
 *  - button fills use #15803D (white text 5.0:1) instead of #16A34A (3.3:1);
 *  - the brand green #16A34A is used for icons/large marks only (≥3:1 UI contrast);
 *  - secondary text #5B6472 (5.6:1 on the canvas) instead of #64748B (4.46:1);
 *  - warning text #B45309 instead of #F59E0B (2.1:1).
 * Components read semantic tokens only — never raw hex values.
 */
import { Platform, type TextStyle } from 'react-native';

export interface Palette {
  background: string;
  surface: string;
  surfaceMuted: string;
  surfacePressed: string;
  hairline: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  /** Brand green for icons, active states and large marks. */
  brand: string;
  /** Fill for primary actions (AA with onAccent). */
  accent: string;
  /** Green used for text and links (AA on canvas and surfaces). */
  accentStrong: string;
  accentSoft: string;
  onAccent: string;
  /** Accent text on an inverted (text-coloured) surface, e.g. the toast's action. */
  inverseAccent: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
  skeleton: string;
  overlay: string;
  shadow: string;
}

export const lightPalette: Palette = {
  background: '#F7F8F5',
  surface: '#FFFFFF',
  surfaceMuted: '#F0F2EE',
  surfacePressed: '#E8EBE6',
  hairline: '#E5E7EB',
  text: '#17211B',
  textSecondary: '#5B6472',
  textTertiary: '#8B95A5',
  brand: '#16A34A',
  accent: '#15803D',
  accentStrong: '#166534',
  accentSoft: '#DCFCE7',
  onAccent: '#FFFFFF',
  inverseAccent: '#86EFAC',
  warning: '#B45309',
  warningSoft: '#FEF3C7',
  danger: '#B91C1C',
  dangerSoft: '#FEE2E2',
  info: '#1D4ED8',
  infoSoft: '#DBEAFE',
  skeleton: '#ECEFEA',
  overlay: 'rgba(16, 21, 18, 0.4)',
  shadow: '#0F1A13',
};

export const darkPalette: Palette = {
  background: '#101512',
  surface: '#19211C',
  surfaceMuted: '#212B25',
  surfacePressed: '#28332C',
  hairline: '#2A352E',
  text: '#E8EDE9',
  textSecondary: '#9AA6B2',
  textTertiary: '#6E7A86',
  brand: '#4ADE80',
  accent: '#4ADE80',
  accentStrong: '#86EFAC',
  accentSoft: '#173A24',
  onAccent: '#0B1F12',
  inverseAccent: '#166534',
  warning: '#FBBF24',
  warningSoft: '#3A2E12',
  danger: '#F87171',
  dangerSoft: '#3D1D1D',
  info: '#93C5FD',
  infoSoft: '#1B2A44',
  skeleton: '#202924',
  overlay: 'rgba(0, 0, 0, 0.55)',
  shadow: '#000000',
};

/** 4-pt grid. */
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const radius = { sm: 10, md: 14, lg: 18, xl: 24, pill: 999 } as const;

/** Minimum touch target (44pt / 48dp). Supermarket mode uses `large`. */
export const touch = { min: 44, comfortable: 52, large: 64 } as const;

/**
 * Inter (excellent Greek coverage, tabular figures). Each weight is its own
 * family so iOS/Android/web all resolve it without synthetic bolding.
 */
export const fontFamilies = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

type Weight = keyof typeof fontFamilies;
const t = (fontSize: number, lineHeight: number, weight: Weight, letterSpacing = 0): TextStyle => ({
  fontFamily: fontFamilies[weight],
  // Web uses the family's own weight; keep fontWeight for the system-font fallback while fonts load.
  fontWeight: Platform.OS === 'web' ? ({ regular: '400', medium: '500', semibold: '600', bold: '700' } as const)[weight] : undefined,
  fontSize,
  lineHeight,
  letterSpacing,
});

export const typography = {
  title1: t(28, 34, 'bold', -0.4),
  title2: t(22, 28, 'bold', -0.3),
  title3: t(19, 24, 'semibold', -0.2),
  headline: t(16, 22, 'semibold', -0.1),
  body: t(16, 23, 'regular', -0.1),
  callout: t(15, 21, 'regular', -0.1),
  subhead: t(14, 20, 'regular', 0),
  subheadStrong: t(14, 20, 'semibold', 0),
  footnote: t(13, 18, 'regular', 0),
  caption: t(12, 16, 'medium', 0),
  overline: t(11, 14, 'semibold', 0.7),
  numeric: { ...t(32, 38, 'bold', -0.5), fontVariant: ['tabular-nums'] as TextStyle['fontVariant'] },
} as const;

export type TypographyVariant = keyof typeof typography;

export function elevation(p: Palette, scheme: 'light' | 'dark', level: 1 | 2 = 1) {
  if (scheme === 'dark') return {}; // dark mode: lifted surfaces + hairlines, no shadows
  return Platform.select({
    ios: {
      shadowColor: p.shadow,
      shadowOpacity: level === 1 ? 0.04 : 0.1,
      shadowRadius: level === 1 ? 8 : 18,
      shadowOffset: { width: 0, height: level === 1 ? 2 : 8 },
    },
    android: { elevation: level === 1 ? 1 : 4 },
    default: { boxShadow: level === 1 ? '0 1px 2px rgba(15,26,19,0.04), 0 2px 8px rgba(15,26,19,0.04)' : '0 8px 24px rgba(15,26,19,0.12)' },
  });
}

export const motion = { fast: 140, base: 220, slow: 320 } as const;

/** Breakpoint where the app switches from bottom tabs to a sidebar. */
export const WIDE_BREAKPOINT = 900;
