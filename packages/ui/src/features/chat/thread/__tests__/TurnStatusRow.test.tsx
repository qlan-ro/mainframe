/** The legacy list's status row: the turn's phase in words, its clock and the background tasks that outlive it. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MainColumnContext } from '@/features/session-panel/main-column';
import { useRightColumn } from '@/store/right-column';

interface Turn {
  isRunning: boolean;
  content: object[];
  state: object;
  permissions: object;
}
type Now = Turn & { extras: object; thread: object };
const turn = await vi.hoisted(async () => {
  const { useSyncExternalStore } = await import('react');
  const listeners = new Set<() => void>();
  const turn = {
    now: {} as Now,
    set: (next: Partial<Turn>) => {
      const now = { ...turn.now, ...next };
      const reply = { id: 'a', role: 'assistant', content: now.content, status: { type: 'running' }, metadata: {} };
      const thread = { isRunning: now.isRunning, messages: now.content.length ? [reply] : [] };
      const state = { chatId: 'chat-1', runState: { type: 'running' }, retry: null, ...now.state };
      turn.now = { ...now, thread, extras: { state, permissions: now.permissions } };
      listeners.forEach((listener) => listener());
    },
    use: <T,>(select: (now: Now) => T) =>
      useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        () => select(turn.now),
      ),
  };
  return turn;
});
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: unknown) => unknown) => turn.use(({ thread }) => select({ thread })),
}));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtras: () => turn.use(({ extras }) => extras),
  useChatExtrasSelector: (select: (extras: unknown) => unknown) => turn.use(({ extras }) => select(extras)),
}));

import {
  createChatThreadState,
  reduceChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { TurnStatusRow } from '../TurnStatusRow';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(125_000);
  turn.set({ isRunning: true, content: [], state: {}, permissions: {} });
});
afterEach(() => vi.useRealTimers());

const change = (next: Partial<Turn>) => act(() => turn.set(next));
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const phase = () => screen.getByTestId('chat-thread-running-text');
const elapsed = () => screen.queryByTestId('chat-thread-running-elapsed')?.textContent;
const reconnecting = () => screen.queryByTestId('chat-retry-status-chat-1');

const retry = { attempt: 2, maxAttempts: 5 };
const text = { type: 'text', text: 'Hello' };
const step = { type: 'tool-call', toolCallId: 'r', toolName: 'Read', args: { file_path: '/a.ts' }, argsText: '{}' };
it.each<[string, Partial<Turn>, string]>([
  ['before anything comes back', {}, 'Thinking'],
  ['while its text streams: the text is the sign', { content: [text] }, ''],
  ['while a step runs: its own row says what it does', { content: [step] }, ''],
  ['while a request waits on the viewer', { permissions: { r: { request: { toolUseId: 'c' } } } }, 'Waiting on you'],
  ['once Stop was clicked', { state: { runState: { type: 'cancelling' } } }, 'Stopping'],
  ['while it compacts', { state: { compacting: true } }, 'Compacting'],
  ['while the provider retries, over the stream', { content: [text], state: { retry } }, 'Reconnecting (2/5)…'],
  ['on a retry with no known maximum', { state: { retry: { attempt: 2 } } }, 'Reconnecting (2)…'],
  ['on a retry with no known attempt', { state: { retry: { attempt: 0 } } }, 'Reconnecting…'],
  [
    'on a retry while a request waits',
    { state: { retry }, permissions: { r: { request: { toolUseId: 'c' } } } },
    'Waiting on you',
  ],
  ['on a retry once Stop was clicked', { state: { retry, runState: { type: 'cancelling' } } }, 'Stopping'],
  ['on a retry while it compacts', { state: { retry, compacting: true } }, 'Compacting'],
])('names the phase of the running turn %s', (_, now, label) => {
  turn.set(now);
  render(<TurnStatusRow />);
  expect(phase().textContent).toBe(label);
  // The viewer is asked in the warning tone; a reconnect only gets the dot, and the test id the e2e waits read.
  expect(phase().classList.contains('text-warning')).toBe(label === 'Waiting on you');
  const isRetry = label.startsWith('Reconnecting');
  const dot = screen.getByTestId('chat-thread-running').querySelector(':scope > span[aria-hidden].bg-warning-dot');
  expect(dot !== null).toBe(isRetry || label === 'Waiting on you');
  expect(reconnecting()?.contains(phase()) ?? false).toBe(isRetry);
  expect(screen.queryByRole('button')).toBeNull();
});

it('clears Compacting when a tool runs after a status reset without a boundary', () => {
  const running = reduceChatThreadState(createChatThreadState('chat-1'), { type: 'run.started' });
  const state = reduceChatThreadState(running, { type: 'compact.started' });
  turn.set({ state });
  render(<TurnStatusRow />);
  expect(phase()).toHaveTextContent('Compacting');
  change({ state: reduceChatThreadState(state, { type: 'compact.reset' }), content: [step] });
  expect(phase()).toBeEmptyDOMElement();
});

it('follows a retry: its numbers at once, again after a higher phase, and gone a second after it clears', () => {
  turn.set({ state: { retry } });
  render(<TurnStatusRow />);
  change({ state: { retry: { attempt: 3, maxAttempts: 5 } } });
  expect(phase()).toHaveTextContent('Reconnecting (3/5)…');
  wait(1000);
  change({ state: { retry, compacting: true } });
  wait(1000);
  expect(phase()).toHaveTextContent('Compacting');
  change({ state: { retry } });
  wait(1000);
  expect(phase()).toHaveTextContent('Reconnecting (2/5)…');
  change({ state: {} });
  wait(1000);
  expect(reconnecting()).toBeNull();
  expect(phase()).toHaveTextContent('Thinking');
});

it.each([
  ['counts from the turn’s start in the daemon', 0, '2m 05s', '2m 07s'],
  ['shows nothing in the first second, then counts from now', undefined, undefined, '2s'],
  ['counts from now when the daemon’s clock is ahead', 999_000, undefined, '2s'],
])('%s', (_, startedAtMs, atOnce, later) => {
  turn.set({ state: { runState: { type: 'running', startedAtMs } } });
  render(<TurnStatusRow />);
  expect(elapsed()).toBe(atOnce);
  wait(2000);
  expect(elapsed()).toBe(later);
  change({ isRunning: false });
  expect(screen.queryByTestId('chat-turn-status')).toBeNull();
  change({ isRunning: true, state: {} });
  wait(1000);
  expect(elapsed()).toBe('1s');
});

const task = { id: 't1', kind: 'command', description: 'dev server', startedAt: 0 };
it('outlives the turn while tasks run, reveals them in Activity, and says when they finished', () => {
  turn.set({ isRunning: false, state: { backgroundTasks: { t1: task, t2: task } } });
  useRightColumn.setState({ activityRequested: false });
  render(
    <MainColumnContext.Provider value>
      <TurnStatusRow />
    </MainColumnContext.Provider>,
  );
  expect(screen.queryByTestId('chat-thread-running')).toBeNull();
  expect(screen.getByTestId('chat-thread-running-tasks')).toHaveTextContent('2 running in the background');
  fireEvent.click(screen.getByTestId('chat-thread-running-tasks'));
  expect(useRightColumn.getState().activityRequested).toBe(true);
  change({ state: { backgroundTasks: {} } });
  expect(screen.getByTestId('chat-thread-tasks-finished')).toHaveTextContent('2 finished in the background');
  wait(1500);
  expect(screen.queryByTestId('chat-turn-status')).toBeNull();
});

it('shows the task count as plain text outside a panel column: a side chat has no Activity to reveal', () => {
  turn.set({ state: { backgroundTasks: { t1: task } } });
  render(<TurnStatusRow />);
  expect(screen.getByText('1 running in the background').tagName).toBe('SPAN');
});
