import { Platform } from 'react-native';

export interface MVTheme {
  name: 'light' | 'dark';
  accent: string;
  accentRGB: string;
  windowBg: string;
  glass: string;
  content: string;
  content2: string;
  raised: string;
  popBg: string;
  popShadow: string;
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
  amber: string;
  green: string;
  codeBg: string;
  umInk: string;
  umCard: string;
  umEdge: string;
  umDash: string;
  statusLight: boolean;
  scrim: string;
}

export const MV_LIGHT: MVTheme = {
  name: 'light',
  accent: '#0a84ff',
  accentRGB: '10,132,255',
  windowBg: '#e9e7e2',
  glass: 'rgba(240,237,231,0.84)',
  content: '#ffffff',
  content2: '#f8f6f2',
  raised: '#f3efe7',
  popBg: '#ffffff',
  popShadow: '0 16px 40px rgba(0,0,0,0.20), 0 0 0 0.5px rgba(0,0,0,0.14)',
  border: 'rgba(0,0,0,0.08)',
  borderH: 'rgba(0,0,0,0.14)',
  hairline: 'rgba(0,0,0,0.06)',
  text: '#1c1c1e',
  text2: '#5e5d5a',
  text3: '#92918d',
  text4: '#bcbab5',
  chipBg: 'rgba(0,0,0,0.05)',
  selBg: 'rgba(10,132,255,0.10)',
  termBg: '#1d1d20',
  termFg: '#e7e6e3',
  termCmt: '#7a7a82',
  termGreen: '#30d158',
  termCyan: '#5ac8fa',
  termAmber: '#ff9f0a',
  red: '#dc3545',
  amber: '#d97706',
  green: '#28a745',
  codeBg: '#fbfaf7',
  umInk: '#1b1e26',
  umCard: 'linear-gradient(180deg, #f4f6fb 0%, #eef1f9 100%)',
  umEdge: 'rgba(40,70,150,0.13)',
  umDash: 'rgba(40,70,150,0.32)',
  statusLight: false,
  scrim: 'rgba(0,0,0,0.28)',
};

export const MV_DARK: MVTheme = {
  name: 'dark',
  accent: '#0a84ff',
  accentRGB: '10,132,255',
  windowBg: '#1b1c25',
  glass: 'rgba(34,36,47,0.85)',
  content: '#262835',
  content2: '#212330',
  raised: '#313447',
  popBg: '#2c2e3d',
  popShadow: '0 18px 44px rgba(0,0,0,0.55), 0 0 0 0.5px rgba(255,255,255,0.10)',
  border: 'rgba(255,255,255,0.10)',
  borderH: 'rgba(255,255,255,0.18)',
  hairline: 'rgba(255,255,255,0.06)',
  text: '#f2f2f8',
  text2: '#a9adc3',
  text3: '#7d8099',
  text4: '#555870',
  chipBg: 'rgba(255,255,255,0.07)',
  selBg: 'rgba(10,132,255,0.30)',
  termBg: '#15161e',
  termFg: '#f0f1f7',
  termCmt: '#6e7294',
  termGreen: '#5af78e',
  termCyan: '#84e8f5',
  termAmber: '#ffb86c',
  red: '#ff6272',
  amber: '#f5a960',
  green: '#50d97c',
  codeBg: '#21222c',
  umInk: '#ebeefb',
  umCard: 'linear-gradient(180deg, #2b2f40 0%, #252938 100%)',
  umEdge: 'rgba(160,180,250,0.22)',
  umDash: 'rgba(160,180,250,0.36)',
  statusLight: true,
  scrim: 'rgba(0,0,0,0.28)',
};

/** RN can't render CSS `linear-gradient()` strings; expose stops for expo-linear-gradient consumers. */
export const MV_GRADIENTS: Record<MVTheme['name'], { umCard: [string, string] }> = {
  light: { umCard: ['#f4f6fb', '#eef1f9'] },
  dark: { umCard: ['#2b2f40', '#252938'] },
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
  opencode: { c: '#a855f7', label: 'opencode' },
};

export const MV_SERVER_TINTS = ['#0a84ff', '#0e9888', '#a855f7', '#d97757', '#e0679d', '#f5a623'];

export function serverTint(id: string): string {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MV_SERVER_TINTS[h % MV_SERVER_TINTS.length];
}

/** Named-color hex fallbacks for `dimBorderColor()`-style helpers that need to alpha-tint 'white'/'black'. */
export const HEX_WHITE = '#ffffff';
export const HEX_BLACK = '#000000';
export const MV_TOGGLE_TRACK = 'rgba(120,120,128,0.32)';

/** NativeWind drops `/opacity` modifiers on function-based Tailwind colors in some slots; tint from a hex token manually. */
export function hexAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
