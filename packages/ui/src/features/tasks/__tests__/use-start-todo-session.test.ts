// @vitest-environment jsdom
// The prefill must await switchToThread, or it lands in the previous thread's composer (#212).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const reload = vi.fn<() => Promise<void>>();
const switchToThread = vi.fn<(id: string) => Promise<void>>();
const setText = vi.fn<(text: string) => void>();

vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ threads: { reload, switchToThread }, composer: { setText } }),
}));

vi.mock('@/lib/api/todos', () => ({
  startTodoSession: vi.fn(),
  moveTodo: vi.fn(),
}));

vi.mock('../use-todos-store', () => ({
  useTodosStore: { getState: () => ({ load: vi.fn().mockResolvedValue(undefined) }) },
}));

import { useStartTodoSession } from '../use-start-todo-session';
import { startTodoSession, moveTodo } from '@/lib/api/todos';

const PORT = 31415;

beforeEach(() => {
  vi.clearAllMocks();
  reload.mockResolvedValue(undefined);
  switchToThread.mockResolvedValue(undefined);
  vi.mocked(startTodoSession).mockResolvedValue({ chatId: 'chat-9', initialMessage: 'Implement the thing' });
});

describe('useStartTodoSession', () => {
  it('moves an open todo to in_progress, starts it, switches to the new chat and prefills it', async () => {
    const { result } = renderHook(() => useStartTodoSession(PORT));
    await result.current('todo-1', 'proj-1', 'open');

    expect(moveTodo).toHaveBeenCalledWith(PORT, 'todo-1', 'in_progress');
    expect(startTodoSession).toHaveBeenCalledWith(PORT, 'todo-1', 'proj-1');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(switchToThread).toHaveBeenCalledWith('chat-9');
    expect(setText).toHaveBeenCalledWith('Implement the thing');
  });

  it('prefills the composer only AFTER the thread switch resolves (no race)', async () => {
    let resolveSwitch!: () => void;
    switchToThread.mockImplementation(
      () =>
        new Promise<void>((r) => {
          resolveSwitch = () => r();
        }),
    );

    const { result } = renderHook(() => useStartTodoSession(PORT));
    const done = result.current('todo-1', 'proj-1');

    // Wait until the switch has been requested; the composer must NOT be
    // prefilled yet because the switch is still pending.
    await vi.waitFor(() => expect(switchToThread).toHaveBeenCalledWith('chat-9'));
    expect(setText).not.toHaveBeenCalled();

    resolveSwitch();
    await done;

    expect(setText).toHaveBeenCalledWith('Implement the thing');
  });
});
