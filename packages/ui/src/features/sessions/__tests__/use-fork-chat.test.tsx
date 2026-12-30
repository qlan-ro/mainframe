/** Where a fork opens, and what its failure says. */
import { act, fireEvent, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

const { aui, forkChat, toastError } = vi.hoisted(() => ({
  aui: { switchToThread: vi.fn(), reload: vi.fn(), state: {} as { mainThreadId: string; threadItems: unknown[] } },
  forkChat: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ threads: { ...aui, getState: () => aui.state } }),
}));
vi.mock('@/lib/api/chats', () => ({ forkChat }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: toastError } }));
vi.mock('../runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

import { NativeSessionNavigation } from '@/features/chat/thread/native-session-navigation';
import { useLayoutStore } from '@/store/layout';
import { useForkChat, type ForkFromMessage } from '../use-fork-chat';

const openNative = vi.fn();
const inNativeApp = ({ children }: { children: ReactNode }) => (
  <NativeSessionNavigation.Provider value={openNative}>{children}</NativeSessionNavigation.Provider>
);
const tabs = () => useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs) ?? [];

function viewing(mainThreadId: string, threadItems: unknown[] = [], activeSessionId = mainThreadId) {
  aui.state = { mainThreadId, threadItems };
  const layout = { top: ['chat' as const], topFlex: {} };
  useLayoutStore.setState({ layout, run: null, sessions: new Map(), activeSessionId });
}
async function fork(from?: ForkFromMessage, wrapper?: typeof inNativeApp) {
  const { result } = renderHook(() => useForkChat(), { wrapper });
  await act(() => result.current('chat-parent', from));
}

beforeEach(() => {
  vi.clearAllMocks();
  viewing('chat-parent');
  forkChat.mockResolvedValue({ id: 'chat-fork', title: 'Another way' });
});

it.each<[string, () => void, ForkFromMessage?]>([
  ['its parent', () => {}],
  ['another session', () => viewing('__LOCALID_1', [{ id: '__LOCALID_1', remoteId: 'chat-other' }], 'chat-other')],
  ['its parent, from one of its messages', () => {}, { fromMessageId: 'msg-2' }],
])('opens as a tab beside %s, which stays the conversation', async (_conversation, view, from) => {
  view();
  await fork(from);
  expect(forkChat.mock.calls).toEqual([[31415, 'chat-parent', ...(from ? [from] : [])]]);
  expect(tabs()).toEqual([
    { id: 'chat-chat-fork', kind: 'chat', title: 'Another way', chatId: 'chat-fork', role: 'fork' },
  ]);
  expect(useLayoutStore.getState().layout.top).toEqual(['chat', 'workspace']);
  expect(aui.switchToThread).not.toHaveBeenCalled();
  expect(aui.reload).toHaveBeenCalledOnce();
  expect(toastError).not.toHaveBeenCalled();
});

it('opens in the chat column when only an unsent draft is in view', async () => {
  viewing('__LOCALID_1');
  await fork();
  expect(tabs()).toEqual([]);
  expect(aui.switchToThread).toHaveBeenCalledExactlyOnceWith('chat-fork');
});

it.each([
  ['a session, whose workspace gets the tab', 'chat-parent', ['chat-fork']],
  ['a draft, and nothing moves', '__LOCALID_1', []],
])('stays with where it was asked for after the user leaves %s', async (_what, askedIn, opened) => {
  viewing(askedIn);
  let answer!: (fork: { id: string; title: string }) => void;
  forkChat.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { result } = renderHook(() => useForkChat());
  const forking = result.current('chat-parent');
  aui.state = { mainThreadId: 'chat-other', threadItems: [] };
  useLayoutStore.getState().setActiveSession('chat-other');
  await act(async () => {
    answer({ id: 'chat-fork', title: 'Another way' });
    await forking;
  });
  expect(tabs()).toEqual([]);
  expect(aui.switchToThread).not.toHaveBeenCalled();
  useLayoutStore.getState().setActiveSession(askedIn);
  expect(tabs().map((tab) => tab.chatId)).toEqual(opened);
  expect(tabs().every((tab) => tab.suppressComposerAutofocus)).toBe(true);
});

it('leaves the keyboard to someone who types on in the parent while it forks', async () => {
  const box = document.body.appendChild(document.createElement('textarea'));
  box.focus();
  let answer!: (fork: { id: string }) => void;
  forkChat.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { result } = renderHook(() => useForkChat());
  const forking = result.current('chat-parent');
  fireEvent.keyDown(box, { key: 'a' });
  await act(async () => {
    answer({ id: 'chat-fork' });
    await forking;
  });
  box.remove();
  expect(tabs()).toEqual([expect.objectContaining({ chatId: 'chat-fork', suppressComposerAutofocus: true })]);
});

it('opens through native navigation, without a tab', async () => {
  await fork(undefined, inNativeApp);
  expect(openNative).toHaveBeenCalledExactlyOnceWith('chat-fork', 'fork');
  expect(tabs()).toEqual([]);
  expect(aui.switchToThread).not.toHaveBeenCalled();
});

it.each([
  ['the daemon’s own message', new Error('Nothing to fork yet'), 'Nothing to fork yet'],
  ['an unknown error without it', {}, 'Unknown error'],
])('says %s when it fails, and opens nothing', async (_what, error, message) => {
  forkChat.mockRejectedValue(error);
  await fork();
  expect(toastError).toHaveBeenCalledExactlyOnceWith('Couldn’t fork the session', { description: message });
  expect(tabs()).toEqual([]);
  expect(aui.switchToThread).not.toHaveBeenCalled();
  expect(aui.reload).not.toHaveBeenCalled();
});
