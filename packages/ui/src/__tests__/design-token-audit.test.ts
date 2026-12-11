import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { PRODUCTION_SOURCES, SRC_ROOT } from './production-sources';

/** A file, or one `file: value` of it, that keeps its literal. */
const LITERAL_COLORS = [
  // xterm.js takes an ITheme, where the app's CSS variables do not resolve.
  'features/terminal/terminal-cache.ts',
  // Brand hues: a theme change must not re-tint them.
  'features/shared/provider-avatar.ts',
];
const OFF_SCALE_TYPE = [
  // The prototype uses an 11px mono selector and 19px welcome text.
  'features/chat/composer/draft-content/DraftTile.tsx',
  'features/sessions/new-thread/NewSessionState.tsx',
  'features/chat/composer/config-toolbar/WorktreePopover.tsx: text-[11.04px]',
  // A 10px initial: text-xs overflows the 15px provider dot.
  'features/settings/SettingsSidebar.tsx',
  // The stock shortcut treatment of the registry primitive.
  'components/ui/command.tsx',
];

it.each<[string, RegExp, string[]]>([
  ['raw color literals', /#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)/g, LITERAL_COLORS],
  [
    'arbitrary type sizes and off-scale tracking',
    /(?:text|tracking|leading)-\[[^\]]+\]|\btracking-(?!tight\b|normal\b|wide\b)[a-z-]+/g,
    OFF_SCALE_TYPE,
  ],
])('keeps the production UI free of %s', (_rule, pattern, exempt) => {
  const offenders = PRODUCTION_SOURCES.flatMap(({ rel, text }) =>
    exempt.includes(rel) ? [] : (text.match(pattern) ?? []).map((match) => `${rel}: ${match}`),
  );
  expect(offenders.filter((offender) => !exempt.includes(offender))).toEqual([]);
});

it('maps the mf-* tokens in @theme, because Tailwind silently drops the utility of an unmapped one', () => {
  const css = readFileSync(join(SRC_ROOT, 'styles/domain-tokens.css'), 'utf8');
  for (const token of ['mf-viewer-check-a', 'mf-viewer-check-b', 'mf-scrim']) {
    expect(css, token).toMatch(new RegExp(`--color-${token}:\\s*var\\(--${token}\\)`));
  }
});
