// @vitest-environment jsdom
// The prefill must await switchToThread, or it lands in the previous thread's composer (#212).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const reload = vi.fn<() => Promise<void>>();
const switchToThread = vi.fn<(id: string) => Promise<void>>();
const setText = vi.fn<(text: string) => void>();
const addAttachment = vi.fn<(file: File) => Promise<void>>();
let composerText = '';

vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({
    threads: {
      reload,
      switchToThread,
      getState: () => ({ mainThreadId: switchToThread.mock.lastCall?.[0] ?? 'origin', threadItems: [] }),
    },
    composer: { setText, addAttachment, getState: () => ({ text: composerText }) },
  }),
}));

const getChat = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/chats', () => ({ getChat }));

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
const requestIds = () => vi.mocked(startTodoSession).mock.calls.map(([, , , requestId]) => requestId);

beforeEach(() => {
  vi.clearAllMocks();
  composerText = '';
  getChat.mockResolvedValue({ id: 'chat-9' });
  reload.mockResolvedValue(undefined);
  switchToThread.mockResolvedValue(undefined);
  addAttachment.mockResolvedValue(undefined);
  vi.mocked(listAttachments).mockResolvedValue([]);
  vi.mocked(startTodoSession).mockResolvedValue({ chatId: 'chat-9', initialMessage: 'Implement the thing' });
});

describe('useStartTodoSession', () => {
  it('opens and prefills a session without moving the task', async () => {
    const { result } = renderHook(() => useStartTodoSession(PORT));
    await result.current('todo-1', 'proj-1');

    expect(moveTodo).not.toHaveBeenCalled();
    expect(startTodoSession).toHaveBeenCalledWith(PORT, 'todo-1', 'proj-1', expect.any(String));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(switchToThread).toHaveBeenCalledWith('chat-9');
    expect(setText).toHaveBeenCalledWith('Implement the thing');
  });

  it('leaves status alone when creation fails and starts only once on two clicks', async () => {
    vi.mocked(startTodoSession).mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useStartTodoSession(PORT));
    const start = () => result.current('todo-2', 'proj-1');
    await Promise.allSettled([start(), start()]);
    expect(moveTodo).not.toHaveBeenCalled();
    expect(startTodoSession).toHaveBeenCalledOnce();
    expect(mfToast.error).toHaveBeenCalled();
  });

  it('repeats a start whose reply was lost under the same request id, and a later start under a new one', async () => {
    vi.mocked(startTodoSession).mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useStartTodoSession(PORT));
    const start = () => result.current('todo-3', 'proj-1');
    await start();
    await start();
    expect(setText).toHaveBeenCalledExactlyOnceWith('Implement the thing');
    await start();
    const [lost, retry, later] = requestIds();
    expect(retry).toBe(lost);
    expect(later).not.toBe(lost);
  });

  it('starts another session when the one of a lost reply is already in use', async () => {
    vi.mocked(startTodoSession)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ chatId: 'used', initialMessage: 'Implement the thing' });
    getChat.mockResolvedValue({ id: 'used', claudeSessionId: 'session-1' });
    const { result } = renderHook(() => useStartTodoSession(PORT));
    await result.current('todo-4', 'proj-1');
    await result.current('todo-4', 'proj-1');
    expect(switchToThread).toHaveBeenCalledExactlyOnceWith('chat-9');
    expect(new Set(requestIds()).size).toBe(2);
  });
});

describe('task prefill', () => {
  it('keeps what was typed in the session above its first message', async () => {
    composerText = 'Use the new API';
    const { result } = renderHook(() => useStartTodoSession(PORT));
    await result.current('todo-1', 'proj-1');
    expect(setText).toHaveBeenCalledWith('Use the new API\n\nImplement the thing');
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

describe('task images', () => {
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
