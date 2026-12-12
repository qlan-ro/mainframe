// @vitest-environment node
/** Rules with behaviour behind them that no component test would miss. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (sheet: string) =>
  readFileSync(new URL(`../../${sheet}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const GLOBALS = read('styles/globals.css');
const APP = read('styles/app.css');

it.each<[what: string, css: string, present: RegExp[], absent?: RegExp[]]>([
  ['the window does not rubber-band past its edge', GLOBALS, [/\n\s*html\s*\{[^}]*overscroll-behavior:\s*none/]],
  [
    'text to approve shows its characters in stored order, left to right, whatever their script',
    GLOBALS,
    [/@utility stored-order \{[^}]*direction:\s*ltr;/, /@utility stored-order \{[^}]*unicode-bidi:\s*bidi-override;/],
  ],
  [
    'native scrollbars are hidden in every engine, with no @supports fork (S3)',
    APP,
    [/ {2}\* \{[^}]*scrollbar-width:\s*none/, / {2}\*::-webkit-scrollbar \{[^}]*display:\s*none/],
    [/@supports selector\(\*::-webkit-scrollbar\)/, /scrollbar-(?:color|gutter)\s*:/],
  ],
  [
    'an overlay scrollbar does not fade under reduced motion',
    APP,
    [/prefers-reduced-motion[\s\S]*\.mf-scrollbar,\s*\.mf-scrollbar > span \{\s*transition: none/],
  ],
  [
    'the row a jump lands on is marked, and still is without motion',
    APP,
    [
      /\[data-activity-flash\] \{[^}]*background-color[^}]*animation: mf-activity-flash 2\.2s/,
      /prefers-reduced-motion: reduce\) \{\s*\[data-activity-flash\] \{\s*animation: none;/,
    ],
  ],
  // A second flash in this sheet would fight the app's over the same name.
  ['the transcript has no flash of its own', read('features/chat/transcript.css'), [], [/mf-activity-flash/]],
])('%s', (_what, css, present, absent = []) => {
  for (const rule of present) expect(css).toMatch(rule);
  for (const rule of absent) expect(css).not.toMatch(rule);
});

// WebKit leaks memory every time it resolves a mask calc() that mixes a percentage and a length. A scroll fade's
// mask is resolved every frame, so shadcn's recipe leaked for as long as a window was open.
it('scroll fades override shadcn’s from outside its layer, without a percentage in a calc()', () => {
  for (const [selector, property] of [
    ['.scroll-fade-y', '--scroll-fade-block'],
    ['.scroll-fade-x', '--scroll-fade-inline'],
    ['@utility scroll-fade-sticky', '--scroll-fade-mask'],
  ] as const) {
    const rules = [...GLOBALS.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const rule = rules.find(([, selectors, body]) => selectors!.includes(selector) && body!.includes(`${property}:`));
    const calcs = rule?.[2]!.match(/calc\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g) ?? [];
    expect(rule, `${property} on ${selector}`).toBeDefined();
    expect(
      calcs.filter((calc) => calc.includes('%')),
      selector,
    ).toEqual([]);
  }
  const before = GLOBALS.slice(0, GLOBALS.indexOf('.scroll-fade-y {'));
  expect(before.split('{').length, 'blocks left open before the overrides').toBe(before.split('}').length);
});
