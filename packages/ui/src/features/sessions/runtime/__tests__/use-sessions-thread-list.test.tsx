import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('@assistant-ui/react', () => ({
  useRemoteThreadListRuntime: () => ({
    threads: { getState: () => ({ mainThreadId: 'missing' }), subscribe: () => () => {} },
  }),
}));
vi.mock('../chats-remote-adapter', () => ({ makeChatsRemoteAdapter: vi.fn() }));
vi.mock('../use-chat-runtime-hook', () => ({ useChatRuntimeHook: vi.fn() }));
vi.mock('../daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

import { makeChatsRemoteAdapter } from '../chats-remote-adapter';
import { useSessionsThreadList } from '../use-sessions-thread-list';

it('makes one chats adapter for the daemon port, and keeps it across renders', () => {
  const { rerender } = renderHook(() => useSessionsThreadList());
  rerender();
  expect(makeChatsRemoteAdapter).toHaveBeenCalledExactlyOnceWith(31415);
});
