import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { listBackgroundTasks } from '@/lib/api/background-tasks';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, running, text, user, chatWork } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn(),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue({ text: 'output so far', truncated: false }),
}));

function extrasWith(backgroundTasks: Record<string, object>) {
  const state = createChatThreadState('chat-fixture');
  return buildChatExtras({} as AcpChatController, 31415, { ...state, backgroundTasks } as typeof state);
}
const header = () => chatWork()[0]!;
const isOpen = () => header().getAttribute('aria-expanded') === 'true';
let roots = 0;

beforeEach(() => {
  useUiPrefs.setState({ finishedWork: 'fold' });
  vi.mocked(listBackgroundTasks).mockReset().mockResolvedValue([]);
  roots++;
});

afterEach(() => vi.useRealTimers());

it('shows a background command as running and its output in its row', async () => {
  vi.setSystemTime(10_000);
  vi.mocked(listBackgroundTasks).mockResolvedValue([
    { id: 'bg', kind: 'bash', toolUseId: 'cmd', status: 'running', startedAt: 5_000 },
  ] as never);
  const command = bash('cmd', 'pnpm dev', {
    args: { command: 'pnpm dev', description: 'Serve', run_in_background: true },
    result: 'Started bg',
  });
  render(
    <TurnFixture
      rootId={`cw-${roots}`}
      messages={[user('Hi'), assistant([command, text('Started')])]}
      extras={extrasWith({ bg: { id: 'bg', kind: 'bash', description: 'x', startedAt: 1 } })}
    />,
  );
  // A background command does not hold its turn open (T1e).
  expect(isOpen()).toBe(false);
  fireEvent.click(header());
  await waitFor(() => expect(screen.getByTestId('chat-row-cmd')).toHaveTextContent(/Serve.*\b5s\b/));
  fireEvent.click(screen.getByTestId('chat-row-cmd-toggle'));
  expect(await screen.findByTestId('chat-bash-output')).toHaveTextContent('output so far');
  await act(async () => {});
});

it('keeps a command that still runs in the background out of a folded run', async () => {
  vi.mocked(listBackgroundTasks).mockResolvedValue([
    { id: 'bg', kind: 'bash', toolUseId: 'cmd', status: 'running', startedAt: Date.now() },
  ] as never);
  const command = bash('cmd', 'pnpm dev', {
    args: { command: 'pnpm dev', run_in_background: true },
    result: 'Started bg',
  });
  render(
    <TurnFixture
      rootId={`cw-${roots}`}
      messages={[user('Hi'), assistant([bash('build', 'pnpm build'), command, text('Started')])]}
      extras={extrasWith({ bg: { id: 'bg', kind: 'bash', description: 'x', startedAt: 1 } })}
    />,
  );
  fireEvent.click(header());
  await waitFor(() => expect(screen.getByTestId('chat-row-cmd')).toHaveTextContent(/Running/));
  expect(screen.getByTestId('chat-row-build')).toBeVisible();
  expect(screen.queryByTestId('chat-step-group-build')).toBeNull();
  await act(async () => {});
});

it('folds a command in progress into its run though the running work lists it', async () => {
  vi.mocked(listBackgroundTasks).mockResolvedValue([
    { id: 'fg', kind: 'bash', toolUseId: 'cmd', status: 'running', startedAt: Date.now() },
  ] as never);
  const waiting = bash('cmd', 'sleep 60', {
    ...running,
    args: { command: 'sleep 60', description: 'Wait for the check' },
  });
  render(
    <TurnFixture
      rootId={`cw-${roots}`}
      messages={[user('Hi'), assistant([bash('build', 'pnpm build'), waiting], 'a', { running: true })]}
      extras={extrasWith({ fg: { id: 'fg', kind: 'bash', description: 'x', startedAt: 1 } })}
      isRunning
    />,
  );
  await act(async () => {});
  expect(screen.getByTestId('chat-step-group-build-toggle')).toHaveAccessibleName('Running: Wait for the check');
  expect(screen.getByTestId('chat-step-group-build-toggle')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByTestId('chat-row-cmd')).toBeNull();
});

it('reads the output of a finished command the CLI moved to the background itself', async () => {
  vi.mocked(listBackgroundTasks).mockResolvedValue([
    { id: 'bg', kind: 'bash', toolUseId: 'cmd', status: 'completed', startedAt: 1 },
  ] as never);
  const launch = 'Command running in background with ID: bg. Output is being written to: /tmp/bg.output';
  render(
    <TurnFixture
      rootId={`cw-${roots}`}
      messages={[user('Hi'), assistant([bash('cmd', 'pnpm test', { result: launch }), text('Started')])]}
      extras={extrasWith({})}
    />,
  );
  fireEvent.click(header());
  expect(screen.getByTestId('chat-row-cmd-receipt')).toHaveTextContent('in the background');
  fireEvent.click(screen.getByTestId('chat-row-cmd-toggle'));
  expect(await screen.findByText('output so far')).toBeVisible();
  await act(async () => {});
});
