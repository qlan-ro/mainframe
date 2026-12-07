import type { Config } from 'tailwindcss';

function mv(name: string) {
  return ({ opacityValue }: { opacityValue?: string }) =>
    opacityValue !== undefined
      ? `rgb(var(--mv-${name}) / ${opacityValue})`
      : `rgb(var(--mv-${name}) / var(--mv-${name}-a, 1))`;
}

/** Tailwind's Config type predates function-based color values; cast the map, not each call. */
const mvColors = {
  accent: mv('accent'),
  'on-accent': mv('on-accent'),
  scrim: mv('scrim'),
  'window-bg': mv('window-bg'),
  glass: mv('glass'),
  content: mv('content'),
  card: mv('card'),
  'content-2': mv('content-2'),
  raised: mv('raised'),
  'pop-bg': mv('pop-bg'),
  border: mv('border'),
  'border-h': mv('border-h'),
  hairline: mv('hairline'),
  text: mv('text'),
  'text-2': mv('text-2'),
  'text-3': mv('text-3'),
  'text-4': mv('text-4'),
  'chip-bg': mv('chip-bg'),
  'sel-bg': mv('sel-bg'),
  'term-bg': mv('term-bg'),
  'term-fg': mv('term-fg'),
  'term-cmt': mv('term-cmt'),
  'term-green': mv('term-green'),
  'term-cyan': mv('term-cyan'),
  'term-amber': mv('term-amber'),
  red: mv('red'),
  amber: mv('amber'),
  green: mv('green'),
  'code-bg': mv('code-bg'),
} as unknown as Record<string, string>;

const config: Config = {
  darkMode: 'class',
  // Tailwind's opacity core plugins always pass an `opacityValue`, so the
  // `var(--mv-*-a)` fallback in `mv()` above could never fire and every
  // translucent token rendered at alpha 1. Disabling them lets the `-a`
  // channel through; explicit `/[0.13]` modifiers still compile.
  corePlugins: {
    backgroundOpacity: false,
    textOpacity: false,
    borderOpacity: false,
  },
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}', './theme/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        mv: mvColors,
      },
      fontFamily: {
        sans: ['System'],
        mono: ['Menlo', 'monospace'],
      },
      fontSize: {
        'mv-34': ['34px', { lineHeight: '41px' }],
        'mv-28': ['28px', { lineHeight: '34px' }],
        'mv-20': ['20px', { lineHeight: '25px' }],
        'mv-17': ['17px', { lineHeight: '22px' }],
        'mv-16': ['16px', { lineHeight: '21px' }],
        'mv-15': ['15px', { lineHeight: '20px' }],
        'mv-14': ['14px', { lineHeight: '19px' }],
        'mv-13': ['13px', { lineHeight: '18px' }],
        'mv-12': ['12px', { lineHeight: '16px' }],
      },
      borderRadius: {
        r11: '11px',
        r13: '13px',
        r22: '22px',
      },
      borderWidth: {
        hairline: '0.5px',
      },
      height: {
        hairline: '0.5px',
      },
    },
  },
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- NativeWind exposes its preset as CommonJS.
  presets: [require('nativewind/preset')],
  plugins: [],
};

export default config;
