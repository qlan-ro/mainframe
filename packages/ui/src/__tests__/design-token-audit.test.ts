import { expect, it } from 'vitest';
import { DEBT } from './design-token-debt';
import {
  MF_UTILITY,
  MF_VARIABLE,
  RULES,
  type Rule,
  declarations,
  definedProperties,
  isMappedUtility,
  themeNames,
} from './design-token-rules';
import { PRODUCTION_SOURCES, PRODUCTION_STYLESHEETS } from './production-sources';

/** Literals that stay, as `file: match` → count, or `file` → count for a palette that cannot use the theme. */
const EXCEPTIONS: Record<string, Record<string, number>> = {
  'raw colour literals': {
    // xterm.js takes an ITheme, where the app's CSS variables do not resolve.
    'features/terminal/terminal-cache.ts': 41,
    // Brand hues: a theme change must not re-tint them.
    'features/shared/provider-avatar.ts': 5,
    // The graphite sidebar's translucent material, one per mode.
    'styles/graphite.css: rgba(226,228,233,.82)': 1,
    'styles/graphite.css: rgba(40,42,46,.82)': 1,
  },
  'CSS named colours in styles': {
    // An SVG mask reads luminance only.
    'lib/icons/bot-filled.tsx: fill="white"': 1,
    'lib/icons/bot-filled.tsx: stroke="black"': 1,
  },
  'stock Tailwind palette utilities': {
    // The stock overlay of the registry primitives.
    'components/ui/alert-dialog.tsx: bg-black': 1,
    'components/ui/dialog.tsx: bg-black': 1,
  },
  'arbitrary or off-scale typography': {
    // The prototype uses an 11px mono selector and 19px welcome text.
    'features/chat/composer/draft-content/DraftTile.tsx: text-[11px]': 1,
    'features/sessions/new-thread/NewSessionState.tsx: text-[19px]': 1,
    'features/sessions/new-thread/NewSessionState.tsx: tracking-[-0.01em]': 1,
    'features/chat/composer/config-toolbar/WorktreePopover.tsx: text-[11.04px]': 3,
    // A 10px initial: text-xs overflows the 15px provider dot.
    'features/settings/SettingsSidebar.tsx: text-[10px]': 1,
    // The stock shortcut treatment of the registry primitive.
    'components/ui/command.tsx: tracking-widest': 1,
  },
};

function found(rule: Rule, allowed: Record<string, number>): Record<string, number> {
  const counts: Record<string, number> = {};
  const add = (rel: string, match: string) => {
    const key = rel in allowed ? rel : `${rel}: ${match}`;
    counts[key] = (counts[key] ?? 0) + 1;
  };
  for (const { rel, text } of PRODUCTION_SOURCES) for (const match of rule.ts(text)) add(rel, match);
  for (const { rel, text } of PRODUCTION_STYLESHEETS) {
    for (const match of rule.css(declarations(text), rel)) add(rel, match);
  }
  return counts;
}

it.each(Object.entries(RULES))('keeps the production UI free of new %s, and the debt list current', (name, rule) => {
  const allowed = { ...EXCEPTIONS[name], ...DEBT[name] };
  expect(found(rule, allowed)).toEqual(allowed);
});

it('flags off-token colour and type, but not token-derived values, geometry or other strings', () => {
  const source = `
    <div className="bg-red-500 hover:bg-white/10 text-[13px] text-2xl tracking-wider size-[52px] w-[calc(100%-1px)]
      text-muted-foreground bg-mf-code-bg bg-(--mf-scrim) bg-[oklch(from_var(--primary)_l_c_h)] fill-[white]" />
    <svg fill="currentColor" stroke="red" />
    const style = { color: 'white', borderColor: 'oklch(0.5 0.1 20)', fontSize: 'var(--text-sm)', lineHeight: '18px', width: 12 };
    type TagColor = 'blue' | 'red';
    color('--background', dark ? fallback : other);
    const background = mix(\`hsl(\${hue} 50% 50%)\`, '#0a84ff');`;
  const component = `
    .card { --tone: #fff; --ink: red; --fade: oklch(from var(--primary) l c h); --gap: 12px; color: var(--tone); }
    .fade { mask-image: linear-gradient(black, transparent); -webkit-mask: linear-gradient(#000, transparent); }
    .a { color: red; background: rgba(0, 0, 0, 0.4); border: 1px solid var(--border, white); transition: opacity 1s; }
    .b { font-size: 13px; line-height: var(--text-sm--line-height); letter-spacing: 0.02em; width: 13px;
      &:hover { outline-color: oklch(0.6 0.2 250); @apply bg-zinc-100 text-foreground text-[17px]; } }`;
  const theme = `:root { --tone: #fff; --ink: white; --shadow: 0 1px 2px rgb(0 0 0 / 0.1); --text-xs--line-height: 1.4; }`;
  const flagged = Object.fromEntries(
    Object.entries(RULES).map(([name, rule]) => [
      name,
      [
        ...rule.ts(source),
        ...rule.css(declarations(component), 'features/card.css'),
        ...rule.css(declarations(theme), 'styles/globals.css'),
      ],
    ]),
  );
  expect(flagged).toEqual({
    'raw colour literals': [
      'oklch(0.5 0.1 20)',
      'hsl(${hue} 50% 50%)',
      '#0a84ff',
      '#fff',
      'rgba(0, 0, 0, 0.4)',
      'oklch(0.6 0.2 250)',
    ],
    'CSS named colours in styles': ['fill-[white]', 'stroke="red"', "color: 'white'", '--ink: red', 'color: red'],
    'stock Tailwind palette utilities': ['bg-red-500', 'bg-white', 'bg-zinc-100'],
    'arbitrary or off-scale typography': [
      'text-[13px]',
      'text-2xl',
      'tracking-wider',
      "lineHeight: '18px'",
      'font-size: 13px',
      'letter-spacing: 0.02em',
      'text-[17px]',
    ],
  });
});

it('uses only mf-* utilities the @theme maps and mf-* variables something defines, since both fail silently', () => {
  const theme = themeNames(PRODUCTION_STYLESHEETS);
  const defined = definedProperties(PRODUCTION_STYLESHEETS, PRODUCTION_SOURCES);
  expect(['bg-mf-code-bg', 'shadow-mf-pop', 'text-mf-tr-ok'].filter((name) => !isMappedUtility(name, theme))).toEqual(
    [],
  );
  expect(
    ['bg-mf-code-bgg', 'shadow-mf-popp', 'text-mf-tr-okk', 'bg-mf-'].filter((name) => isMappedUtility(name, theme)),
  ).toEqual([]);
  expect(defined.has('--mf-scrimm')).toBe(false);

  const unknown = [...PRODUCTION_SOURCES, ...PRODUCTION_STYLESHEETS].flatMap(({ rel, text }) =>
    [
      ...(text.match(MF_UTILITY) ?? []).filter((utility) => !isMappedUtility(utility, theme)),
      ...[...text.matchAll(MF_VARIABLE)].map(([, name]) => name!).filter((name) => !defined.has(name)),
    ].map((reference) => `${rel}: ${reference}`),
  );
  expect(unknown).toEqual([]);
});

it('maps the mf-* aliases Tailwind would otherwise drop to their own variables', () => {
  const css = PRODUCTION_STYLESHEETS.find(({ rel }) => rel === 'styles/domain-tokens.css')!.text;
  for (const token of ['mf-viewer-check-a', 'mf-viewer-check-b', 'mf-scrim']) {
    expect(css, token).toMatch(new RegExp(`--color-${token}:\\s*var\\(--${token}\\)`));
  }
});
