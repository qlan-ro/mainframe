import { expect, it } from 'vitest';
import { fittingTabs } from '../fitting-tabs';

const tab = (id: string, title = id, live = false) => ({ id, title, live });
const LONG = '0042_add_idempotency_keys_to_transfers.sql';

it.each([
  [
    'shows every tab when their smallest widths fit',
    ['rate-limiter.ts', 'window.ts', 'rate-limits.md', 'usage.csv'],
    480,
    4,
  ],
  ['shows fewer in a narrower row', ['rate-limiter.ts', 'window.ts', 'rate-limits.md', 'usage.csv'], 420, 2],
  ['counts a short name at its own width', ['rate-limiter.ts', 'zsh', 'web', 'api'], 420, 4],
])('%s', (_, names, row, count) => {
  expect(
    fittingTabs(
      names.map((name) => tab(name)),
      names[0]!,
      row,
    ),
  ).toEqual(names.slice(0, count));
});

it('keeps the open tab in sight, wherever it stands', () => {
  const tabs = ['one-file.ts', 'two-file.ts', 'three-file.ts', 'four-file.ts', 'five-file.ts'].map((name) => tab(name));
  expect(fittingTabs(tabs, 'five-file.ts', 400)).toEqual(['one-file.ts', 'five-file.ts']);
  expect(fittingTabs(tabs, 'five-file.ts', 60)).toEqual(['five-file.ts']);
});

it('lets a very long open name leave room for a tab beside it', () => {
  expect(fittingTabs([tab('web', 'web', true), tab('sql', LONG)], 'sql', 380)).toEqual(['web', 'sql']);
});
