import { create } from 'zustand';
import { act, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TaskSessionIndex } from '../TaskSessionIndex';
import { TaskCardActions } from '../TaskCardActions';
import type { Todo } from '@/lib/api/todos';
import { importTaskSessions } from '../import-task-sessions';

const request = vi.hoisted(() => vi.fn());
const useItems = create<{ items: unknown[] }>(() => ({ items: [] }));
vi.mock('@/features/sessions/runtime/use-thread-items', () => ({ useThreadItems: () => useItems((s) => s.items) }));
const useWork = create<{ snapshot?: { projects: unknown[] } }>(() => ({}));
vi.mock('@/features/cloud/workspace', () => ({ useSharedWork: () => useWork() }));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@assistant-ui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@assistant-ui/react')>()),
  useAui: () => ({ threads: { reload: vi.fn() } }),
}));
vi.mock('@/lib/api/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/http')>()),
  request,
}));

function Board() {
  return (
    <TooltipProvider>
      <TaskSessionIndex port={31532}>
        <TaskCardActions
          todo={{ id: 'p', number: 1, status: 'open' } as Todo}
          menu={false}
          onMenu={vi.fn()}
          onDelete={vi.fn()}
          onStartSession={vi.fn()}
        />
      </TaskSessionIndex>
    </TooltipProvider>
  );
}

it('shows requests and failures from a worker before opening a chat and restores Start on deletion', () => {
  const session = {
    id: 'a',
    remoteId: 'a',
    status: 'regular',
    custom: { taskKey: 'todo:p', projectId: 'app', hasPending: true, waitingReason: 'question', updatedAt: Date.now() },
  };
  useItems.setState({ items: [session] });
  render(<Board />);
  expect(screen.getByRole('button', { name: /^Question/ })).toBeVisible();
  act(() =>
    useItems.setState({
      items: [
        { ...session, custom: { taskKey: 'todo:p', projectId: 'app', failedAt: '2026-01-01', updatedAt: Date.now() } },
      ],
    }),
  );
  expect(screen.getByRole('button', { name: /^Failed/ })).toBeVisible();
  act(() => useItems.setState({ items: [] }));
  expect(screen.getByRole('button', { name: 'Start session' })).toBeInTheDocument();
});

it('imports old links once for this worker after a failed attempt and waits for cloud membership', async () => {
  const name = 'mf-task-sessions';
  const other = JSON.stringify(['studio', 'private']);
  localStorage.setItem(
    name,
    JSON.stringify({
      state: {
        sessions: {
          [JSON.stringify(['local', 'private'])]: ['one'],
          [JSON.stringify(['local', 'issue:seat:i'])]: ['two'],
          [other]: ['three'],
        },
      },
    }),
  );
  request.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ imported: 1 });
  await expect(importTaskSessions(31532)).rejects.toThrow('offline');
  await importTaskSessions(31532);
  await importTaskSessions(31532, [{ membershipId: 'seat', id: 'cloud' }]);
  expect(request.mock.calls.slice(1).map((call) => call[2].links)).toEqual([
    [{ chatId: 'one', taskKey: 'todo:private' }],
    [{ chatId: 'two', taskKey: 'issue:cloud:i' }],
  ]);
  expect(JSON.parse(localStorage.getItem(name)!).state.sessions).toEqual({ [other]: ['three'] });
  localStorage.removeItem(name);
});

it('says once that the import failed, however often the team’s projects refresh', async () => {
  const name = 'mf-task-sessions';
  const sessions = { [JSON.stringify(['local', 'private'])]: ['one'] };
  localStorage.setItem(name, JSON.stringify({ state: { sessions } }));
  request.mockReset().mockRejectedValue(new Error('offline'));
  render(<Board />);
  for (const calls of [1, 2, 3]) {
    await waitFor(() => expect(request).toHaveBeenCalledTimes(calls));
    act(() => useWork.setState({ snapshot: { projects: [] } }));
  }
  await waitFor(() => expect(request).toHaveBeenCalledTimes(4));
  expect(toast.error).toHaveBeenCalledOnce();
  localStorage.removeItem(name);
});
