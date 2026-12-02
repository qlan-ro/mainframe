// @vitest-environment node
/**
 * The transcript's own inks on the surfaces it puts them on (T1: text at least
 * 4.5:1 in both themes). Every surface is composited over each ground a message
 * can sit on: the thread, a marker's card, the user's bubble, a hovered row.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { composite, contrast, parseRules, resolveOklch, toRgba, type Decls, type RGBA } from './css-color';

const TEXT_MIN = 4.49;
const SHEETS = ['styles/globals.css', 'styles/domain-tokens.css', 'styles/app.css', 'features/chat/transcript.css'].map(
  (name) => parseRules(readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8')),
);
const LAYERS = { light: [':root', ':root:not(.dark)'], dark: [':root', '.dark'] } as const;
type Theme = keyof typeof LAYERS;

function tokens(theme: Theme): Decls {
  const out: Decls = {};
  for (const layer of LAYERS[theme]) for (const rules of SHEETS) Object.assign(out, rules.get(layer) ?? {});
  return out;
}

function palette(theme: Theme) {
  const t = tokens(theme);
  const color = (token: string): RGBA => {
    if (t[token] === undefined) throw new Error(`missing token ${token}`);
    return toRgba(resolveOklch(t[token], (name) => t[name]!));
  };
  const over = (top: RGBA, ground: RGBA) => composite(top, ground);
  const tint = (token: string, share: number) => ({ ...color(token), a: share });
  return { color, over, tint };
}

/** The share of ink in a changed line's background, as the sheet states it. */
function tintShare(selector: string): number {
  const share = new RegExp(`(?:^|\\s)\\.${selector} \\{[^}]*?(\\d+)%, transparent`).exec(CSS)?.[1];
  if (!share) throw new Error(`no tint on ${selector}`);
  return Number(share) / 100;
}

/** The full-row hover fills a row's component states: a cover over the row whose hover paints a ground. */
function hoverFills(component: string): number {
  const source = readFileSync(new URL(`../../features/chat/messages/turn/${component}.tsx`, import.meta.url), 'utf8');
  return [...source.matchAll(/absolute inset-0[^'"]*hover:bg-/g)].length;
}

const TRACE = readFileSync(new URL('../../components/ui/trace.tsx', import.meta.url), 'utf8');

const CSS = readFileSync(new URL('../../features/chat/transcript.css', import.meta.url), 'utf8');

/** What a changed line re-points the code inks to. */
const TINT_INKS: Record<string, string> = Object.fromEntries(
  [
    ...(/\.mf-tr-add,\s*\.mf-tr-del \{([^}]*)\}/.exec(CSS)?.[1] ?? '').matchAll(/(--mf-code-\w+): var\((--[\w-]+)\)/g),
  ].map((found) => [found[1]!, found[2]!]),
);

/** What the bubble re-points one of the app's tokens to: its fill (`bg-muted`) and its inks. */
function bubbleToken(token: string): string {
  const target = new RegExp(`\\.mf-tr-bubble \\{[^}]*?\\s${token}: var\\((--[\\w-]+)\\)`).exec(CSS)?.[1];
  if (!target) throw new Error(`the bubble leaves ${token} alone`);
  return target;
}

it('re-points the app’s inks on every surface that tints its ground', () => {
  expect(CSS).toMatch(
    /\.bg-mf-tr-code,\s*\.bg-mf-tr-term \{\s*--muted-foreground: var\(--mf-tr-muted\);\s*--fail: var\(--mf-tr-code-fail\);/,
  );
  expect(CSS).toMatch(/\.bg-mf-tr-code \.mf-link,[^{]*\{\s*color: var\(--mf-tr-code-link\)/);
  expect(CSS).toMatch(/\.mf-tr-bubble \{\s*--muted-foreground: var\(--mf-tr-muted\);\s*--primary: var\(--mf-tr-link\)/);
});

it('marks the row a jump lands on, and still does without motion', () => {
  const app = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  // One rule, the session panel's: a second one here would fight it over the same name.
  expect(CSS).not.toContain('mf-activity-flash');
  expect(app).toMatch(/\[data-activity-flash\] \{[^}]*background-color[^}]*animation: mf-activity-flash 2\.2s/);
  expect(app).toMatch(/prefers-reduced-motion: reduce\) \{\s*\[data-activity-flash\] \{\s*animation: none;/);
});

describe.each(['light', 'dark'] as const)('the transcript’s text in %s', (theme) => {
  const { color, over, tint } = palette(theme);
  const background = color('--background');
  const grounds = { thread: background, card: color('--card') };
  const bubble = over(color(bubbleToken('--muted')), background);
  const codeOn = (ground: RGBA) => over(color('--mf-tr-code'), ground);

  const check = (ink: string, surface: string, ground: RGBA) =>
    expect(contrast(over(color(ink), ground), ground), `${ink} on ${surface}`).toBeGreaterThanOrEqual(TEXT_MIN);
  const all = (inks: readonly string[], surface: string, ground: RGBA) => {
    for (const ink of inks) check(ink, surface, ground);
  };
  const INKS = [
    '--foreground',
    '--muted-foreground',
    '--mf-tr-link',
    '--mf-tr-ok',
    '--mf-tr-del',
    '--fail',
    '--warning',
  ];

  it('reads on the thread and on a card', () => {
    for (const [name, ground] of Object.entries(grounds)) all(INKS, name, ground);
  });
  it.each(['RowDisclosure', 'WorkHeader'])('reads on a hovered row of %s', (component) => {
    // On Trace (#471) a hovered row keeps the thread's ground: the trigger turns its ink to foreground (fail and
    // warn keep theirs) and paints nothing, and no cover of the row's own paints one either.
    expect(hoverFills(component)).toBe(0);
    const trigger = /'group\/trace-collapsible-trigger [^']*'/.exec(TRACE)?.[0] ?? '';
    expect(trigger).toContain('hover:text-foreground');
    expect(trigger).not.toMatch(/hover:bg-/);
    all(['--foreground', '--fail', '--warning'], `a hovered ${component}`, background);
  });
  const BUBBLE_INKS = ['--foreground', '--muted-foreground', '--primary'].map(bubbleToken);
  it('reads in the user’s bubble', () => all(BUBBLE_INKS, 'the bubble', bubble));

  const CODE_INKS = [
    '--mf-code-kw',
    '--mf-code-str',
    '--mf-code-fn',
    '--mf-code-type',
    '--mf-code-num',
    '--mf-code-cmt',
  ];

  it('reads on a code surface', () => {
    for (const [name, ground] of Object.entries(grounds))
      all(
        ['--foreground', '--mf-tr-muted', '--mf-tr-code-link', '--mf-tr-link', '--mf-tr-code-fail'],
        `code on ${name}`,
        codeOn(ground),
      );
    check(bubbleToken('--foreground'), 'inline code in the bubble', codeOn(bubble));
  });

  it('reads on a changed line', () => {
    for (const [line, tintInk, ink] of [
      ['mf-tr-add', '--mf-tr-ok', '--mf-tr-add-ink'],
      ['mf-tr-del', '--mf-tr-del', '--mf-tr-del-ink'],
    ] as const) {
      const ground = over(tint(tintInk, tintShare(line)), codeOn(background));
      // A changed line is highlighted like any other (#474), so the code inks read on its tint too: the ones
      // the tint re-points, as re-pointed, and the rest as they are.
      const inks = CODE_INKS.map((code) => TINT_INKS[code] ?? code);
      all([ink, '--foreground', '--mf-tr-muted', ...inks], line, ground);
    }
  });

  it('reads in the terminal', () => {
    for (const [name, ground] of Object.entries(grounds))
      all(
        ['--mf-tr-term-ink', '--mf-tr-term-ok', '--mf-tr-term-err', '--mf-tr-muted', '--mf-tr-term-muted'],
        `the terminal on ${name}`,
        over(color('--mf-tr-term'), ground),
      );
  });
});
