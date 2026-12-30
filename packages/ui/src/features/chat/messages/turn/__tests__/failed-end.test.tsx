/** The turn the chat ends on keeps its steps open when its last failure was never made good. */
import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { createFlag } from '../../../thread/scroll-owner-state';
import { assistant, bash, denied, failed, plainList, running, text, user } from './fixtures';
import { show } from './transcript-harness';

const jump = vi.hoisted(() => ({ away: false }));
vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('../../../runtime/use-away-from-tail', async (original) => ({
  ...(await original<object>()),
  useAwayFromTail: () => jump.away,
}));

const records = () => screen.queryAllByTestId(/^chat-work-toggle-/);
const opened = () => records().map((record) => record.getAttribute('aria-expanded') === 'true');
const row = (id: string) => screen.queryByTestId(`chat-row-${id}`);

const turn = (id: string, ...steps: ReturnType<typeof bash>[]): ThreadMessage[] => [
  user('Go', `u-${id}`),
  assistant([...steps, text('That is it.')], id),
];
const ok = (id: string) => bash(id, `ls ${id}`);
const bad = (id: string) => bash(id, `lint ${id}`, failed);
const working = (id: string, ...steps: ReturnType<typeof bash>[]) => [
  user('Go', `u-${id}`),
  assistant(steps, id, { running: true }),
];

beforeEach(() => {
  jump.away = false;
  useUiPrefs.setState({ finishedWork: 'fold', showRunningSteps: true });
});

it('keeps every step of the turn in place when it ends on a failure, and folds it when the next turn starts', () => {
  const { update } = show(working('a', ok('a1'), bash('a2', 'lint a2', running)), { scroll: plainList() });
  const first = row('a1');
  update(turn('a', ok('a1'), bad('a2')));
  expect(opened()).toEqual([true]);
  expect(row('a1')).toBe(first);
  expect(row('a2')).toHaveTextContent('boom');

  update([...turn('a', ok('a1'), bad('a2')), ...working('b', bash('b1', 'ls', running))]);
  expect(opened()).toEqual([false]);
  expect(row('a1')).toBeNull();
});

const tests = (id: string, counts: string) =>
  bash(id, 'pnpm test 2>&1 | tail -5', {
    result: ` Test Files  ${counts.includes('failed') ? '1 failed | 18 passed' : '19 passed'} (19)\n      Tests  ${counts} (128)`,
  });

it.each([
  ['a later step worked', [bad('a1'), ok('a2')], [false]],
  ['no step failed', [ok('a1'), ok('a2')], [false]],
  ['the last step was denied, not failed', [ok('a1'), bash('a2', 'rm', denied)], [false]],
  ['the last step failed', [ok('a1'), bad('a2')], [true]],
  ['its tests failed, then another step worked', [tests('a1', '2 failed | 126 passed'), ok('a2')], [true]],
  ['the same tests passed later', [tests('a1', '2 failed | 126 passed'), tests('a2', '128 passed'), ok('a3')], [false]],
])('decides by how the turn ended: %s', (_what, steps, open) => {
  const { update } = show(working('a', ...steps), { scroll: plainList() });
  update(turn('a', ...steps));
  expect(opened()).toEqual(open);
});

it('opens an old chat with only its last turn unfolded', () => {
  show([...turn('a', bad('a1')), ...turn('b', bad('b1')), ...turn('c', bad('c1'))], { scroll: plainList() });
  expect(opened()).toEqual([false, false, true]);
});

it('leaves the last turn of a window around a jump target folded', () => {
  jump.away = true;
  show([...turn('a', bad('a1')), ...turn('b', bad('b1'))], { scroll: plainList() });
  expect(opened()).toEqual([false, false]);
});

it('stays as the viewer folded it, also when it is drawn again', () => {
  const messages = turn('a', ok('a1'), bad('a2'));
  const { update, unmount } = show(messages, { scroll: plainList(), rootId: 'folded-by-hand' });
  fireEvent.click(records()[0]!);
  expect(opened()).toEqual([false]);
  update([...messages]);
  expect(opened()).toEqual([false]);
  unmount();
  show(messages, { scroll: plainList(), rootId: 'folded-by-hand' });
  expect(opened()).toEqual([false]);
});

it('waits for a reader above the tail before a new turn folds the failed one', () => {
  const pinned = createFlag();
  pinned.set(true);
  const scroll = { ...plainList(), isFollowing: () => pinned.get(), pinned };
  const failedTurn = turn('a', ok('a1'), bad('a2'));
  const { update } = show(failedTurn, { scroll });
  act(() => pinned.set(false));
  update([...failedTurn, ...working('b', bash('b1', 'ls', running))]);
  expect(opened()).toEqual([true]);
  act(() => pinned.set(true));
  expect(opened()).toEqual([false]);
});
