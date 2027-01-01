import { Platform } from 'react-native';
import { desktopPalette } from './desktop-palette.generated';

export interface MVTheme {
  name: 'light' | 'dark';
  accent: string;
  onAccent: string;
  accentInk: string;
  live: string;
  windowBg: string;
  glass: string;
  content: string;
  card: string;
  content2: string;
  raised: string;
  popBg: string;
  border: string;
  borderH: string;
  hairline: string;
  text: string;
  text2: string;
  text3: string;
  text4: string;
  chipBg: string;
  selBg: string;
  termBg: string;
  termFg: string;
  termCmt: string;
  termGreen: string;
  termCyan: string;
  termAmber: string;
  red: string;
  fail: string;
  amber: string;
  green: string;
  codeBg: string;
  statusLight: boolean;
  scrim: string;
  findTint: string;
}

export const MV_LIGHT: MVTheme = {
  name: 'light',
  ...desktopPalette.light,
  statusLight: false,
};

export const MV_DARK: MVTheme = {
  name: 'dark',
  ...desktopPalette.dark,
  statusLight: true,
};

/** RN Views support one native shadow, not the CSS multi-layer `box-shadow`; the hairline ring is a separate border. */
export interface MVShadow {
  shadowColor: string;
  shadowOffset: { width: number; height: number };
  shadowOpacity: number;
  shadowRadius: number;
  ringColor: string;
  ringWidth: number;
}

export const MV_SHADOWS: Record<MVTheme['name'], MVShadow> = {
  light: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.2,
    shadowRadius: 40,
    ringColor: 'rgba(0,0,0,0.14)',
    ringWidth: 0.5,
  },
  dark: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.55,
    shadowRadius: 44,
    ringColor: 'rgba(255,255,255,0.10)',
    ringWidth: 0.5,
  },
};

/** `undefined` uses the platform system font (SF Pro on iOS, Roboto on Android). */
export const MV_FONT: string | undefined = undefined;
export const MV_MONO = Platform.select<string>({ ios: 'Menlo', default: 'monospace' });

/**
 * The floating tab bar occupies 76px from the screen bottom (24px offset + 52px pill).
 * Scrollable tab content must pad past it or its last row is unreachable.
 */
export const MV_TAB_BAR_CLEARANCE = 120;

export interface MVAdapter {
  c: string;
  label: string;
}

export const MV_ADAPTERS: Record<string, MVAdapter> = {
  claude: { c: '#d97757', label: 'Claude' },
  codex: { c: '#0e9888', label: 'Codex' },
  gemini: { c: '#3574f0', label: 'Gemini' },
  grok: { c: '#71767b', label: 'Grok' },
  opencode: { c: '#a855f7', label: 'opencode' },
};

export const MV_SERVER_TINTS = ['#0a84ff', '#0e9888', '#a855f7', '#d97757', '#e0679d', '#f5a623'];

export function serverTint(id: string): string {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MV_SERVER_TINTS[h % MV_SERVER_TINTS.length];
}

export const HEX_BLACK = '#000000';
/** The app icon's colours, the same in light and dark. */
export const BRAND = { tile: '#111113', mark: '#FF5400' };
export const MV_TOGGLE_TRACK = 'rgba(120,120,128,0.32)';

/** NativeWind drops `/opacity` modifiers on function-based Tailwind colors in some slots; tint from a hex token manually. */
export function hexAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
