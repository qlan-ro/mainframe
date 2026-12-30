/** What stands under a message that waits for its new worktree; only the worker is faked. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { DaemonEvent, WorktreeSetup } from '@qlan-ro/mainframe-types';

const worker = vi.hoisted(() => ({
  hear: undefined as undefined | ((event: unknown) => void),
  api: { readWorktreeSetup: vi.fn(), retryWorktreeSetup: vi.fn(), startWithoutSetup: vi.fn() },
}));
vi.mock('@/lib/api/worktree-setup', () => worker.api);
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    connected: true,
    onEvent: (hear: (event: unknown) => void) => {
      worker.hear = hear;
      return () => {};
    },
    subscribeConnection: () => () => {},
  },
}));
vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtrasSelector: (read: (extras: object) => unknown) => read({ state: { chatId: 'c1' } }),
}));

import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useWorktreeSetup } from '../use-worktree-setup';
import { WorktreeSetupRow } from '../WorktreeSetupRow';

function Row() {
  const setup = useWorktreeSetup();
  return setup && <WorktreeSetupRow {...setup} />;
}
const running: WorktreeSetup = { status: 'running', startedAt: 1, output: '$ pnpm install\nProgress: resolved 12' };
const say = (setup: WorktreeSetup | null, chatId = 'c1') =>
  act(() => worker.hear?.({ type: 'worktree.setup', chatId, setup } satisfies DaemonEvent));

beforeEach(() => {
  vi.resetAllMocks();
  worker.api.readWorktreeSetup.mockResolvedValue(running);
  worker.api.startWithoutSetup.mockResolvedValue(undefined);
  worker.api.retryWorktreeSetup.mockResolvedValue(undefined);
});

it('follows this chat’s setup from what it was on opening to its end, with a way past it', async () => {
  render(<Row />, { wrapper: ({ children }) => <DaemonPortProvider port={7}>{children}</DaemonPortProvider> });
  expect(await screen.findByText('Setting up the worktree')).toBeInTheDocument();
  say(null, 'another');
  say({ ...running, output: '$ pnpm install\nDone' });
  expect(screen.getByRole('region', { name: 'Setup output' })).toHaveTextContent('$ pnpm installDone');
  fireEvent.click(screen.getByRole('button', { name: 'Start now' }));
  await waitFor(() => expect(worker.api.startWithoutSetup).toHaveBeenCalledExactlyOnceWith(7, 'c1'));
  say(null);
  expect(screen.queryByText('Setting up the worktree')).toBeNull();
});

it('says why a setup failed and lets someone choose', async () => {
  render(<Row />, { wrapper: ({ children }) => <DaemonPortProvider port={7}>{children}</DaemonPortProvider> });
  await screen.findByText('Setting up the worktree');
  say({ ...running, status: 'failed', exitCode: 1, output: '$ pnpm install\nno token' });
  expect(screen.getByRole('alert')).toHaveTextContent('Setting up the worktree failed');
  expect(screen.getByRole('region')).toHaveTextContent('no tokenexit 1');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(worker.api.retryWorktreeSetup).toHaveBeenCalledExactlyOnceWith(7, 'c1'));
  fireEvent.click(screen.getByRole('button', { name: 'Start anyway' }));
  await waitFor(() => expect(worker.api.startWithoutSetup).toHaveBeenCalledExactlyOnceWith(7, 'c1'));
});
