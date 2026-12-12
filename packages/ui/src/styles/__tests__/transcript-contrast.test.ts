// @vitest-environment node
/**
 * The transcript's own inks on the surfaces it puts them on (T1: text at least
 * 4.5:1 in both themes). Every surface is composited over each ground a message
 * can sit on: the thread, a marker's card, the user's bubble.
 */
import { expect, it } from 'vitest';
import { palette, readSource, THEMES } from './contrast-sources';
import type { RGBA } from './css-color';

const TEXT = 4.49;
const CSS = readSource('features/chat/transcript.css');

/** The first group of `pattern` in the transcript's sheet. */
function found(pattern: RegExp): string {
  const match = pattern.exec(CSS)?.[1];
  if (!match) throw new Error(`transcript.css has no ${pattern}`);
  return match;
}

/** The share of ink in a changed line's background, as the sheet states it. */
const tintShare = (line: string): number =>
  Number(found(new RegExp(`(?:^|\\s)\\.${line} \\{[^}]*?(\\d+)%, transparent`))) / 100;

/** What the bubble re-points one of the app's tokens to: its fill (`bg-muted`) and its inks. */
const bubbleToken = (token: string): string =>
  found(new RegExp(`\\.mf-tr-bubble \\{[^}]*?\\s${token}: var\\((--[\\w-]+)\\)`));

/** The code inks on a changed line: the ones its tint re-points, as re-pointed, and the rest as they are. */
function changedLineInks(): string[] {
  const rule = found(/\.mf-tr-add,\s*\.mf-tr-del \{([^}]*)\}/);
  return ['kw', 'str', 'fn', 'type', 'num', 'cmt'].map(
    (ink) => new RegExp(`--mf-code-${ink}: var\\((--[\\w-]+)\\)`).exec(rule)?.[1] ?? `--mf-code-${ink}`,
  );
}

it.each(THEMES)('the transcript’s text reads on every surface it lands on — %s', (theme) => {
  const { over, tooFaint, surfaces } = palette(theme);
  const { background: thread, card } = surfaces;
  const bubble = over(thread, bubbleToken('--muted'));
  const code = (ground: RGBA) => over(ground, '--mf-tr-code');
  const onCode = { 'code on the thread': code(thread), 'code on a card': code(card) };
  const onTerminal = {
    'the terminal': over(thread, '--mf-tr-term'),
    'a terminal on a card': over(card, '--mf-tr-term'),
  };
  const added = { 'an added line': over(code(thread), '--mf-tr-ok', tintShare('mf-tr-add')) };
  const removed = { 'a removed line': over(code(thread), '--mf-tr-del', tintShare('mf-tr-del')) };

  const inks = [
    '--foreground',
    '--muted-foreground',
    '--mf-tr-link',
    '--mf-tr-ok',
    '--mf-tr-del',
    '--fail',
    '--warning',
  ];
  const codeInks = ['--foreground', '--mf-tr-muted', '--mf-tr-code-link', '--mf-tr-link', '--mf-tr-code-fail'];
  const terminalInks = ['ink', 'ok', 'err', 'muted'].map((ink) => `--mf-tr-term-${ink}`);
  const lineInks = ['--foreground', '--mf-tr-muted', ...changedLineInks()];
  expect(
    tooFaint([
      [inks, 1, TEXT, { 'the thread': thread, 'a card': card }],
      [['--foreground', '--muted-foreground', '--primary'].map(bubbleToken), 1, TEXT, { 'the bubble': bubble }],
      [codeInks, 1, TEXT, onCode],
      [[bubbleToken('--foreground')], 1, TEXT, { 'inline code in the bubble': code(bubble) }],
      [['--mf-tr-add-ink', ...lineInks], 1, TEXT, added],
      [['--mf-tr-del-ink', ...lineInks], 1, TEXT, removed],
      [['--mf-tr-muted', ...terminalInks], 1, TEXT, onTerminal],
    ]),
  ).toEqual([]);
});

it('re-points the app’s inks on every surface that tints its ground', () => {
  expect(CSS).toMatch(
    /\.bg-mf-tr-code,\s*\.bg-mf-tr-term \{\s*--muted-foreground: var\(--mf-tr-muted\);\s*--fail: var\(--mf-tr-code-fail\);/,
  );
  expect(CSS).toMatch(/\.bg-mf-tr-code \.mf-link,[^{]*\{\s*color: var\(--mf-tr-code-link\)/);
  expect(CSS).toMatch(/\.mf-tr-bubble \{\s*--muted-foreground: var\(--mf-tr-muted\);\s*--primary: var\(--mf-tr-link\)/);
});

// On Trace (#471) a hovered row keeps the ground it is measured on above: the trigger turns its ink to foreground
// (fail and warn keep theirs) and paints nothing, and no cover of the row's own paints one either.
it('leaves the ground of a hovered row alone', () => {
  for (const row of ['RowDisclosure', 'WorkHeader'])
    expect(readSource(`features/chat/messages/turn/${row}.tsx`)).not.toMatch(/absolute inset-0[^'"]*hover:bg-/);
  const trigger = /'group\/trace-collapsible-trigger [^']*'/.exec(readSource('components/ui/trace.tsx'))?.[0];
  expect(trigger).toContain('hover:text-foreground');
  expect(trigger).not.toMatch(/hover:bg-/);
});
