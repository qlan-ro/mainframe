import { expect, it } from 'vitest';
import { mergeResumedRecords } from '../merge-resumed-records';

it.each([
  [
    ['a', 'c'],
    ['a', 'b', 'c'],
    ['a', 'b', 'c'],
  ],
  [['a'], ['b'], ['a', 'b']],
  [
    ['a', 'b'],
    ['a', 'b'],
    ['a', 'b'],
  ],
])('merges saved %j and live %j in order', (saved, live, expected) => {
  const records = (ids: string[]) =>
    ids.map((id) => ({
      id,
      role: 'assistant' as const,
      createdAt: new Date(0),
      metadata: { custom: {} },
      content: [],
      status: { type: 'complete' as const, reason: 'stop' as const },
    }));
  expect(mergeResumedRecords(records(saved), records(live)).map(({ id }) => id)).toEqual(expected);
});
