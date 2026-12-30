import { expect, it } from 'vitest';
import type { DiffLine } from '../diff-preview';
import { wordRanges } from '../diff-words';

const marked = (before: string, after: string) => {
  const lines = [
    { kind: 'del', text: before, hunk: 0 },
    { kind: 'add', text: after, hunk: 0 },
  ] as unknown as DiffLine[];
  const ranges = wordRanges(lines);
  return lines.map(({ text }, i) => (ranges.get(i) ?? []).map(([from, to]) => text.slice(from, to)));
};

it.each([
  ['one piece put in is one mark', 'retry(send)', 'retry(send, { times: 3 })', [], [', { times: 3 }']],
  ['one piece taken out is one mark', 'await send(message, now)', 'await send(message)', [', now'], []],
  ['a piece put in cuts no word', 'pick bar', 'pick baz bar', [], ['baz']],
  [
    'words a comma apart share a mark',
    'call(first, second, last)',
    'call(alpha, omega, last)',
    ['first, second'],
    ['alpha, omega'],
  ],
])('%s', (_what, before, after, removed, added) => {
  expect(marked(before, after)).toEqual([removed, added]);
});
