import { expect, it } from 'vitest';
import { buildTagCascade } from '../build-tag-cascade';

it.each([
  ['renames it in place', ['alpha', 'beta'], 'alpha2', ['alpha2', 'beta']],
  ['merges it into a tag the thread already has', ['alpha', 'alpha2'], 'alpha2', ['alpha2']],
  ['deletes it', ['alpha', 'beta'], null, ['beta']],
])('%s on the threads that carry it only', (_what, tags, to, newTags) => {
  const threads = [
    { id: 't1', custom: { tags } },
    { id: 't2', custom: { tags: ['gamma'] } },
  ];
  expect(buildTagCascade(threads, 'alpha', to)).toEqual([{ id: 't1', newTags }]);
});
