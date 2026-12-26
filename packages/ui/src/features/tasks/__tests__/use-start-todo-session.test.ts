// @vitest-environment jsdom
// The prefill must await switchToThread, or it lands in the previous thread's composer (#212).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const reload = vi.fn<() => Promise<void>>();
const switchToThread = vi.fn<(id: string) => Promise<void>>();
const setText = vi.fn<(text: string) => void>();
const addAttachment = vi.fn<(file: File) => Promise<void>>();

vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ threads: { reload, switchToThread }, composer: { setText, addAttachment } }),
}));

const listChats = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/chats', () => ({ listChats }));

vi.mock('@/lib/api/todos', () => ({
  startTodoSession: vi.fn(),
  moveTodo: vi.fn(),
  listAttachments: vi.fn(),
  getAttachment: vi.fn(),
}));

vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

vi.mock('../use-todos-store', () => ({
  useTodosStore: { getState: () => ({ load: vi.fn().mockResolvedValue(undefined) }) },
}));

import { useStartTodoSession } from '../use-start-todo-session';
import { getAttachment, listAttachments, moveTodo, startTodoSession } from '@/lib/api/todos';
import { mfToast } from '@/lib/toast';

const PORT = 31415;

beforeEach(() => {
  vi.clearAllMocks();
  reload.mockResolvedValue(undefined);
  switchToThread.mockResolvedValue(undefined);
  addAttachment.mockResolvedValue(undefined);
  vi.mocked(listAttachments).mockResolvedValue([]);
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

  it('leaves status alone when creation fails and starts only once on two clicks', async () => {
    vi.mocked(startTodoSession).mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useStartTodoSession(PORT));
    const start = () => result.current('todo-2', 'proj-1', 'open');
    await Promise.allSettled([start(), start()]);
    expect(moveTodo).not.toHaveBeenCalled();
    expect(startTodoSession).toHaveBeenCalledOnce();
    expect(mfToast.error).toHaveBeenCalled();
    listChats.mockResolvedValueOnce([{ id: 'recovered', taskKey: 'todo:todo-2' }]);
    await start();
    expect(switchToThread).toHaveBeenCalledWith('recovered');
    expect(startTodoSession).toHaveBeenCalledOnce();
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

  it('attaches the images of the task to the new chat', async () => {
    const meta = { id: 'a1', filename: 'crash.png', mimeType: 'image/png', sizeBytes: 3, createdAt: '2026-01-01' };
    vi.mocked(listAttachments).mockResolvedValue([meta]);
    vi.mocked(getAttachment).mockResolvedValue({ data: btoa('png'), meta });

    const { result } = renderHook(() => useStartTodoSession(PORT));
    await result.current('todo-1', 'proj-1');

    const files = addAttachment.mock.calls.map(([{ name, type, size }]) => ({ name, type, size }));
    expect(files).toEqual([{ name: 'crash.png', type: 'image/png', size: 3 }]);
    expect(switchToThread.mock.invocationCallOrder[0]).toBeLessThan(addAttachment.mock.invocationCallOrder[0]!);
  });

  it('starts the session without the images it cannot load, and says so', async () => {
    vi.mocked(listAttachments).mockRejectedValue(new Error('offline'));

    const { result } = renderHook(() => useStartTodoSession(PORT));
    await result.current('todo-1', 'proj-1');

    expect(setText).toHaveBeenCalledWith('Implement the thing');
    expect(mfToast.error).toHaveBeenCalledWith('Could not attach the images of this task');
  });
});
