/** A running group's clock: the time of the step that runs now, as that step's own row counts it. */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, failed, plainList, running, text, user } from './fixtures';
import { show } from './transcript-harness';

const drawn = vi.hoisted(() => ({ bubbles: 0 }));
vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('../../UserBubble', () => ({
  UserBubble: () => {
    drawn.bubbles++;
    return null;
  },
}));

const NOW = 1_800_000_000_000;
const ago = (seconds: number) => ({ timing: { startedAt: NOW - seconds * 1000 } });
const ended = (from: number, to: number) => ({
  timing: { startedAt: NOW - from * 1000, completedAt: NOW - to * 1000 },
});
const live = (...calls: ReturnType<typeof bash>[]) => [user('Hi'), assistant(calls, 'a', { running: true })];
const receipt = () => screen.queryByTestId('chat-step-group-one-receipt')?.textContent;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  useUiPrefs.setState({ finishedWork: 'fold', showRunningSteps: false });
});
afterEach(() => void vi.useRealTimers());

it('counts from the start of the running step, not of the group, and goes on from there after a reload', async () => {
  const messages = live(bash('one', 'ls', ended(900, 899)), bash('two', 'pnpm test', { ...running, ...ago(600) }));
  const { unmount } = show(messages, { scroll: plainList() });
  expect(receipt()).toBe('10m 00s');
  await pass(3000);
  expect(receipt()).toBe('10m 03s');
  unmount();
  await pass(2000);
  show(messages, { scroll: plainList() });
  expect(receipt()).toBe('10m 05s');
});

it('starts again with the next step at once, beside the failures, and goes when the group is over', async () => {
  const one = bash('one', 'ls', { ...failed, ...ended(90, 80) });
  const { update } = show(live(one, bash('two', 'pwd', { ...running, ...ago(75) })), { scroll: plainList() });
  expect(receipt()).toBe('1 failed · 1m 15s');
  await pass(2500);
  const two = bash('two', 'pwd', { timing: { startedAt: NOW - 75_000, completedAt: NOW + 2400 } });
  update(live(one, two, bash('three', 'ls', { ...running, timing: { startedAt: NOW + 2500 } })));
  expect(receipt()).toBe('1 failed · 0s');
  await pass(1000);
  expect(receipt()).toBe('1 failed · 1s');
  update([user('Hi'), assistant([one, two, bash('three', 'ls'), text('Done.')], 'a')]);
  fireEvent.click(screen.getByTestId(/^chat-work-toggle-/));
  expect(receipt()).toBeUndefined();
});

it('shows no clock for a step whose start nobody recorded', () => {
  show(live(bash('one', 'ls'), bash('two', 'pwd', running)), { scroll: plainList() });
  expect(screen.getByTestId('chat-step-group-one')).toHaveTextContent(/^Running pwd$/);
  expect(receipt()).toBeUndefined();
});

it('ticks in its own row: the rest of the transcript is not drawn again', async () => {
  show(live(bash('one', 'ls'), bash('two', 'pwd', { ...running, ...ago(1) })), { scroll: plainList() });
  await pass(0);
  const before = drawn.bubbles;
  expect(before).toBeGreaterThan(0);
  await pass(5000);
  expect(receipt()).toBe('6s');
  expect(drawn.bubbles).toBe(before);
});
