import { expect, it } from 'vitest';
import { carryRowKeys, type KeyedRow } from '../use-row-keys';

/** Rows by id: `a…` is an assistant’s, `standin…` the stand-in for a coming reply, any other the user’s. */
const rows = (ids: string): KeyedRow[] =>
  ids.split(' ').map((id) => {
    const standIn = id.startsWith('standin');
    const assistant = standIn || id.startsWith('a');
    return { id, user: !assistant, assistant, standIn };
  });

it.each<[string, string, Record<string, string>, string, Record<string, string>]>([
  ['keeps a carried key while its row stays', 'u1 u2', { u2: 'local:1' }, 'u1 u2 a2', { u2: 'local:1' }],
  ['drops it with the row', 'u1 u2 a2', { u2: 'local:1' }, 'a2', {}],
  ['pairs bubbles oldest first', 'u1 local:1 local:2', {}, 'u1 u2 u3', { u2: 'local:1', u3: 'local:2' }],
  ['skips an older page that lands meanwhile', 'u5 a5 local:1', {}, 'u3 a3 u5 a5 u6', { u6: 'local:1' }],
  ['pairs nothing when no bubble left', 'u1', {}, 'u1 u2', {}],
  ['pairs nothing when a bubble left alone', 'u1 local:1', {}, 'u1', {}],
  ['pairs nothing with a new assistant row', 'u1 local:1', {}, 'u1 a1', {}],
  ['gives a bubble that comes back its own key', 'u1 u2', { u2: 'local:1' }, 'u1 u2 local:1', {}],
])('%s', (_, before, keys, after, expected) => {
  const carried = new Map(Object.entries(keys));
  const next = carryRowKeys(rows(before), carried, rows(after));
  expect(Object.fromEntries(next)).toEqual(expected);
  // Nothing changed: the same map, so no row draws again.
  if (JSON.stringify(expected) === JSON.stringify(keys)) expect(next).toBe(carried);
});

it('carries a reply item (shadcn) through the prompt’s confirmation, an older page and the first live batch', () => {
  const confirmed = rows('older prior prompt standin-2');
  const pending = carryRowKeys(rows('prior local:1 standin-1'), new Map(), confirmed, true);
  const live = carryRowKeys(confirmed, pending, rows('older prior prompt a1 a2'), true);
  expect(Object.fromEntries(live)).toEqual({ prompt: 'local:1', a1: 'standin-1' });
});
