import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useBookmarks, type TurnBookmark } from './use-bookmarks';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  requestEmpty: vi.fn(),
  error: vi.fn(),
  subscribe: vi.fn<(listener: (event: { type: string; chatId?: string }) => void) => () => void>(() => () => {}),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useKnownDaemonPort: () => 1 }));
vi.mock('@/lib/api/http', () => ({ ...mocks, apiBase: () => 'http://localhost:1' }));
vi.mock('@/lib/daemon/ws-client', () => ({ daemonWs: { onEvent: mocks.subscribe } }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: mocks.error } }));

it('keeps the newest successful snapshot across delayed and failed refreshes', async () => {
  const bookmark = { messageId: 'prompt', excerpt: 'A prompt', turnTime: 123 };
  let resolveInitial!: (rows: TurnBookmark[]) => void;
  mocks.request
    .mockReturnValueOnce(
      new Promise<TurnBookmark[]>((resolve) => {
        resolveInitial = resolve;
      }),
    )
    .mockResolvedValueOnce([bookmark])
    .mockRejectedValueOnce(new Error('offline'));
  const { result, unmount } = renderHook(() => useBookmarks('chat'));
  const emit = mocks.subscribe.mock.calls[0]![0];
  expect(result.current.ready).toBe(false);
  await act(async () => emit({ type: 'chat.bookmarks_changed', chatId: 'other' }));
  expect(mocks.request).toHaveBeenCalledTimes(1);
  await act(async () => emit({ type: 'chat.bookmarks_changed', chatId: 'chat' }));
  await act(async () => resolveInitial([]));
  expect(result.current).toMatchObject({ rows: [bookmark], ready: true });
  await act(async () => emit({ type: 'connection.ready' }));
  expect(mocks.request).toHaveBeenCalledTimes(3);
  expect(result.current).toMatchObject({ rows: [bookmark], ready: true });

  mocks.requestEmpty.mockRejectedValueOnce(new Error('offline'));
  await act(async () => {
    await result.current.change(bookmark, false);
  });
  expect(mocks.error).toHaveBeenCalledWith('Couldn’t remove the bookmark', { description: 'offline' });
  expect(result.current.pending.size).toBe(0);
  unmount();
});

it('retries a failed initial load without a WebSocket event', async () => {
  vi.useFakeTimers();
  mocks.request.mockReset();
  const bookmark = { messageId: 'prompt', excerpt: 'A prompt', turnTime: 123 };
  mocks.request.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([bookmark]);
  const { result, unmount } = renderHook(() => useBookmarks('retry-chat'));
  try {
    await act(async () => {});
    expect(result.current.ready).toBe(false);
    await act(async () => vi.runAllTimersAsync());
    expect(result.current).toMatchObject({ rows: [bookmark], ready: true });
    expect(mocks.request).toHaveBeenCalledTimes(2);
  } finally {
    unmount();
    vi.useRealTimers();
  }
});
