/** useOffloadRelease over the real release and draft stash; `offload-release.test.ts` has the release's own rules. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';

const h = vi.hoisted(() => {
  const listeners = new Set<(event: DaemonEvent) => void>();
  const state = { mainThreadId: '', threadItems: [{ id: 'chat-5', remoteId: 'chat-5' }] };
  const detach = vi.fn();
  const threads = { getState: () => state, item: ({ id }: { id: string }) => ({ detach: () => detach(id) }) };
  return { listeners, state, detach, client: { threads } };
});
vi.mock('../../../../lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: (listener: (event: DaemonEvent) => void) => {
      h.listeners.add(listener);
      return () => h.listeners.delete(listener);
    },
  },
}));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAui: () => h.client,
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: h.state }),
}));

import { useMountedConversations } from '@/features/workspace-chat/mounted-conversations';
import { captureIfMarked, takeStash } from '@/features/chat/runtime/draft-stash';
import { chatControllerRegistry } from '../chat-controller-registry';
import { useOffloadRelease } from '../use-offload-release';

const NONE = new Set<string>();
const dispose = vi.spyOn(chatControllerRegistry, 'dispose');

beforeEach(() => vi.clearAllMocks());

it.each([
  ['the chat column', 'chat-5', NONE],
  ['a workspace tab', 'chat-9', new Set(['chat-5'])],
])('releases an offloaded chat when it leaves %s, its draft kept', (_where, mainThreadId, held) => {
  h.state.mainThreadId = mainThreadId;
  useMountedConversations.setState({ held });
  const { rerender, unmount } = renderHook(() => useOffloadRelease());
  act(() => h.listeners.forEach((listener) => listener({ type: 'chat.offloaded', chatId: 'chat-5' })));
  rerender();
  expect(h.detach).not.toHaveBeenCalled();

  h.state.mainThreadId = 'chat-9';
  act(() => useMountedConversations.setState({ held: NONE }));
  rerender();
  expect(h.detach).toHaveBeenCalledExactlyOnceWith('chat-5');
  expect(dispose).toHaveBeenCalledExactlyOnceWith('chat-5');
  captureIfMarked('chat-5', { text: 'draft', attachments: [] });
  expect(takeStash('chat-5')?.text).toBe('draft');

  unmount();
  expect(h.listeners.size).toBe(0);
});
