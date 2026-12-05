// @vitest-environment node
import { expect, it } from 'vitest';
import { color, readSheet, resolve } from './contrast-sources';
import { composite, contrast, parseRules } from './css-color';

const graphite = readSheet('styles/graphite.css');
const rules = parseRules(graphite);
const modes = [
  { theme: 'light', selector: '[data-graphite] [data-window-sidebar]', wallpaper: 0 },
  { theme: 'dark', selector: '.dark[data-graphite] [data-window-sidebar]', wallpaper: 255 },
];

it.each(modes)(
  'keeps Graphite foregrounds readable on the worst selected row in $theme',
  ({ theme, selector, wallpaper }) => {
    const block = graphite.slice(graphite.indexOf(selector + ' {')).split('}')[0]!;
    const channels = /background: rgba\(([^)]+)\)/.exec(block)![1]!.split(',').map(Number);
    const tint = { r: channels[0]!, g: channels[1]!, b: channels[2]!, a: channels[3]! };
    const tokens = { ...resolve(theme), ...rules.get(selector) };
    const alpha = Number(/(\d+)%/.exec(tokens['--chrome-selected']!)![1]) / 100;
    const backing = { r: wallpaper, g: wallpaper, b: wallpaper, a: 1 };
    const selected = composite({ ...color(tokens, '--foreground'), a: alpha }, composite(tint, backing));
    for (const token of [
      '--muted-foreground',
      '--warning',
      '--ink-secondary',
      '--accent-ink',
      '--live',
      '--focus',
      '--primary',
      '--warning-dot',
      '--destructive',
      '--fail',
    ]) {
      expect(contrast(color(tokens, token), selected), token).toBeGreaterThanOrEqual(4.5);
    }
    expect(
      contrast(composite({ ...color(tokens, '--sidebar-foreground'), a: 0.8 }, selected), selected),
    ).toBeGreaterThanOrEqual(4.5);
  },
);

it.each(modes)('keeps the idle dot visible on plain and selected tabs in $theme', ({ theme }) => {
  const tokens = resolve(theme);
  const ground = color(tokens, '--background');
  const idle = color(tokens, '--idle-dot');
  for (const a of [0, 0.05, theme === 'light' ? 0.09 : 0.12]) {
    expect(contrast(idle, composite({ ...color(tokens, '--foreground'), a }, ground))).toBeGreaterThanOrEqual(3);
  }
});
