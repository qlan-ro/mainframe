import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listBackgroundTasks } from '@/lib/api/background-tasks';
import { useUiPrefs } from '@/store/ui-prefs';
import { extrasWith, listTask } from './background-tasks';
import { assistant, bash, running, text, user } from './fixtures';
import { header, isOpen, show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn(),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue({ text: 'output so far', truncated: false }),
}));

beforeEach(() => {
  useUiPrefs.setState({ finishedWork: 'fold' });
  vi.mocked(listBackgroundTasks).mockReset().mockResolvedValue([]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('draws a command that still runs in the background on its own, with its time and its output', async () => {
  vi.setSystemTime(20_000);
  listTask({ kind: 'bash', toolUseId: 'cmd', startedAt: 5_000 });
  const command = bash('cmd', 'pnpm dev', {
    args: { command: 'pnpm dev', description: 'Serve', run_in_background: true },
    result: 'Started bg',
  });
  show([user('Hi'), assistant([bash('build', 'pnpm build'), command, text('Started')])], {
    extras: extrasWith('bash'),
  });
  // A background command does not hold its turn open (T1e).
  expect(isOpen()).toBe(false);
  fireEvent.click(header());
  await waitFor(() => expect(screen.getByTestId('chat-row-cmd')).toHaveTextContent(/Running.*Serve.*\b15s\b/));
  // Nor does it fold into a run with the calls before it.
  expect(screen.getByTestId('chat-row-build')).toBeVisible();
  expect(screen.queryByTestId('chat-step-group-build')).toBeNull();
  fireEvent.click(screen.getByTestId('chat-row-cmd-toggle'));
  expect(await screen.findByTestId('chat-bash-output')).toHaveTextContent('output so far');
  await act(async () => {});
});

it('folds a command in progress into its run though the running work lists it', async () => {
  listTask({ kind: 'bash', toolUseId: 'cmd' });
  const waiting = bash('cmd', 'sleep 60', {
    ...running,
    args: { command: 'sleep 60', description: 'Wait for the check' },
  });
  show([user('Hi'), assistant([bash('build', 'pnpm build'), waiting], 'a', { running: true })], {
    extras: extrasWith('bash'),
  });
  await act(async () => {});
  const run = screen.getByTestId('chat-step-group-build-toggle');
  expect(run).toHaveAccessibleName(/^Running: Wait for the check\s*\d+h \d+m$/);
  expect(run).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByTestId('chat-row-cmd')).toBeNull();
});

it('reads the output of a finished command the CLI moved to the background itself', async () => {
  listTask({ kind: 'bash', toolUseId: 'cmd', status: 'completed' });
  const result = 'Command running in background with ID: bg. Output is being written to: /tmp/bg.output';
  show([user('Hi'), assistant([bash('cmd', 'pnpm test', { result }), text('Started')])], { extras: extrasWith() });
  fireEvent.click(header());
  expect(screen.getByTestId('chat-row-cmd-receipt')).toHaveTextContent('in the background');
  fireEvent.click(screen.getByTestId('chat-row-cmd-toggle'));
  expect(await screen.findByText('output so far')).toBeVisible();
  await act(async () => {});
});

const elsewhere = [{ id: 'bg', kind: 'agent', toolUseId: 'elsewhere', status: 'running', startedAt: 1 }] as never;
it.each([
  ['could not be read', () => Promise.reject(new Error('offline')), elsewhere],
  ['does not name a running agent yet', () => Promise.resolve([]), elsewhere],
  ['never names it', () => Promise.resolve([]), [] as never],
])('asks once more for a list of tasks that %s, with the turn folded all along', async (_what, first, then) => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(listBackgroundTasks).mockImplementationOnce(first).mockResolvedValue(then);
  show([user('Hi'), assistant([bash('b', 'ls'), text('Done')])], { extras: extrasWith('agent') });
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(isOpen()).toBe(false);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(isOpen()).toBe(false);
  expect(listBackgroundTasks).toHaveBeenCalledTimes(2);
  await act(() => vi.advanceTimersByTimeAsync(600_000));
  expect(listBackgroundTasks).toHaveBeenCalledTimes(2);
});
