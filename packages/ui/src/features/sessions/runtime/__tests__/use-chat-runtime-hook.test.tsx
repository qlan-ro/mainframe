/** Which of a chat's instances is live, and which owns the composer (and so takes the stashed draft). */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useChatThreadRuntime } from '../../../chat/runtime/use-chat-thread-runtime';
import { useMountedConversations } from '../../../workspace-chat/mounted-conversations';
import { chatControllerRegistry } from '../chat-controller-registry';
import { useChatRuntimeHook } from '../use-chat-runtime-hook';

const aui = vi.hoisted(() => ({
  threadListItem: {} as { id: string; remoteId?: string; status?: string },
  threads: { mainThreadId: '' },
}));
vi.mock('@assistant-ui/react', () => ({ useAuiState: (select: (s: typeof aui) => unknown) => select(aui) }));
vi.mock('../chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: vi.fn(() => ({ hasRemoteId: () => true })) },
}));
vi.mock('../../../chat/runtime/use-chat-thread-runtime', () => ({ useChatThreadRuntime: vi.fn() }));
vi.mock('../daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

const lastOptions = () => vi.mocked(useChatThreadRuntime).mock.lastCall?.[2];
const composeInTabs = (...ids: string[]) => useMountedConversations.setState({ composing: new Set(ids) });

beforeEach(() => {
  vi.clearAllMocks();
  composeInTabs();
});

it.each([
  ['the conversation', 'chat-9', 'chat-9', [], { active: true, ownsComposer: true, shownInTab: false }],
  ['a warm session off screen', 'chat-9', 'other', [], { active: false, ownsComposer: false, shownInTab: false }],
  ['a draft with no daemon chat', undefined, 'chat-9', [], { active: false, ownsComposer: true, shownInTab: false }],
  ['open in a tab only', 'chat-9', 'other', ['chat-9'], { active: false, ownsComposer: false, shownInTab: true }],
  ['beside another chat’s tab', 'chat-9', 'chat-9', ['other'], { active: true, ownsComposer: true, shownInTab: false }],
])('%s', (_what, remoteId, mainThreadId, tabs, expected) => {
  aui.threadListItem = { id: 'chat-9', remoteId };
  aui.threads = { mainThreadId };
  composeInTabs(...tabs);
  renderHook(() => useChatRuntimeHook());
  expect(lastOptions()).toEqual({ archived: false, chatId: 'chat-9', ...expected });
});

it('keys the controller by the item’s stable id, and waits for a tab to go before it takes the composer back', () => {
  aui.threadListItem = { id: '__LOCALID_x', remoteId: 'chat-5' };
  aui.threads = { mainThreadId: '__LOCALID_x' };
  // `switchToThread` moves mainThreadId first; the tab unmounts a commit later and stashes its draft on the way out.
  composeInTabs('__LOCALID_x');
  renderHook(() => useChatRuntimeHook());
  expect(chatControllerRegistry.getOrCreate).toHaveBeenCalledWith('__LOCALID_x', 31415, 'chat-5');
  expect(lastOptions()).toEqual({
    archived: false,
    active: true,
    chatId: '__LOCALID_x',
    ownsComposer: false,
    shownInTab: true,
  });
  act(() => composeInTabs());
  expect(lastOptions()).toEqual({
    archived: false,
    active: true,
    chatId: '__LOCALID_x',
    ownsComposer: true,
    shownInTab: false,
  });
});

it('keeps an archived transcript live for Find without claiming the composer', () => {
  aui.threadListItem = { id: 'old', remoteId: 'old', status: 'archived' };
  aui.threads = { mainThreadId: 'old' };
  renderHook(() => useChatRuntimeHook());
  expect(lastOptions()).toEqual({
    chatId: 'old',
    active: true,
    archived: true,
    ownsComposer: false,
    shownInTab: false,
  });
});
