// Drives the real sync store, which GitHubSyncControl.test.tsx replaces.
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getLink, listPairs, type LinkStatus } from '@/lib/api/todos-github';
import { GitHubSyncControl } from '../GitHubSyncControl';
import { useGitHubSyncStore } from '../use-github-sync-store';

vi.mock('@/lib/api/todos-github', () => ({ getLink: vi.fn(), listPairs: vi.fn() }));

const loadTasks = vi.fn();
vi.mock('../../use-todos-store', () => ({
  useTodosStore: { getState: () => ({ load: loadTasks }) },
}));

const status = (running: boolean): LinkStatus => ({
  link: {
    projectId: 'proj-abc',
    owner: 'qlan-ro',
    repo: 'mainframe',
    remoteName: 'origin',
    credentialLabel: 'github',
    lastSyncedAt: null,
  },
  running,
  latestRunId: null,
  workflowLabels: { prefixes: [], labels: [] },
});
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const pill = () => screen.getByTestId('tasks-github-pill');

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(getLink).mockResolvedValue(status(true));
  vi.mocked(listPairs).mockResolvedValue([]);
});
afterEach(() => vi.useRealTimers());

it('notices that a run another client started has ended, and loads the tasks it changed', async () => {
  useGitHubSyncStore.getState().init(31415, 'proj-abc');
  await useGitHubSyncStore.getState().load();
  render(
    <TooltipProvider>
      <GitHubSyncControl />
    </TooltipProvider>,
  );
  vi.mocked(getLink).mockRejectedValueOnce(new Error('offline'));
  await wait(6000);
  expect(pill()).toHaveTextContent('syncing…');
  expect(loadTasks).not.toHaveBeenCalled();

  vi.mocked(getLink).mockResolvedValue(status(false));
  await wait(3000);
  expect(pill()).toHaveTextContent('never synced');
  expect(loadTasks).toHaveBeenCalledExactlyOnceWith(31415, 'proj-abc');

  vi.mocked(getLink).mockClear();
  await wait(60_000);
  expect(getLink).not.toHaveBeenCalled();
});
