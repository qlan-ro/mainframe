import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { countFirstAttempts } from './first-attempt-count.mjs';

const recorded = JSON.parse(readFileSync(new URL('./fixtures/first-attempt.json', import.meta.url), 'utf8'));
const prs = ['feature-1', 'feature-2', 'feature-7', 'no-runs-yet'].map((branch) => ({ branch }));

test('counts recorded heads by their first finished attempt', () => {
  assert.deepEqual(countFirstAttempts(recorded, prs), {
    all: { finished: 6, passed: 2 },
    firstHeads: { finished: 2, passed: 1 },
    superseded: 1,
    botHeads: 2,
    causes: [
      { cause: 'Design: canvas and coverage / stale desktop boards', heads: 3 },
      { cause: 'UI: unit tests / src/features/chat/composer/send/__tests__/words-to-task.test.tsx', heads: 1 },
      {
        cause:
          'UI: unit tests / src/features/git/__tests__/ConflictView.test.tsx > hands the files of a undefined conflict to the agent’s composer, and closes',
        heads: 1,
      },
    ],
    flaky: [
      {
        cause:
          'Daemon: tests (other) / mainframe-computer tests::switch::each_time_it_is_switched_on_has_a_name_of_its_own',
        heads: 1,
      },
    ],
  });
});

test('a later head of the same PR does not count as its first', () => {
  const again = recorded
    .filter(({ sha }) => sha === 'head-green')
    .map((run) => ({ ...run, sha: 'head-later', branch: 'feature-2', created: '2027-01-01T00:00:00Z' }));
  const { all, firstHeads } = countFirstAttempts([...recorded, ...again], prs);
  assert.deepEqual(all, { finished: 7, passed: 3 });
  assert.deepEqual(firstHeads, { finished: 2, passed: 1 });
});

test('a cancelled run counts as failed once one of its checks had failed', () => {
  const cancelled = (...names) =>
    recorded
      .filter(({ sha }) => sha === 'head-green')
      .map((run) => ({ ...run, first: 'cancelled', failures: names.map((name) => ({ name, step: 'Test' })) }));
  assert.deepEqual(countFirstAttempts(cancelled('Changed areas', 'Required checks'), prs).all, {
    finished: 1,
    passed: 0,
  });
  assert.deepEqual(countFirstAttempts(cancelled('Required checks'), prs).all, { finished: 0, passed: 0 });
});
