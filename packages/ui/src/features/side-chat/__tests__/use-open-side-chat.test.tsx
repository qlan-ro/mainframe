/** Opening a side chat by hand: which session it lands in, and what a daemon failure shows. */
import { act, fireEvent, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ switchToThread: vi.fn(), openSideChat: vi.fn(), error: vi.fn() }));
let mainThreadId = 'parent';
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({
    threads: { switchToThread: mocks.switchToThread, getState: () => ({ mainThreadId, threadItems: [] }) },
  }),
}));
vi.mock('@/lib/api/chats', () => ({ openSideChat: mocks.openSideChat }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: mocks.error } }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

import { takeTurn } from '@/features/sessions/navigation-turn';
import { useLayoutStore } from '@/store/layout';
import { __resetSideChatRegistryForTests, isRegisteredSideChatId } from '../side-chat-ids';
import { claimFirstOpen } from '../side-chat-tab-store';
import { useOpenSideChat } from '../use-open-side-chat';

function showing(sessionId: string) {
  mainThreadId = sessionId;
  useLayoutStore.setState({ activeSessionId: sessionId });
}
const onScreen = () => useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs.map((tab) => tab.chatId)) ?? [];
const takesKeyboard = () => !useLayoutStore.getState().run!.panes[0]!.tabs[0]!.suppressComposerAutofocus;
const open = (...args: [string, boolean?]) => {
  const { result } = renderHook(() => useOpenSideChat());
  return act(() => result.current(...args));
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.openSideChat.mockResolvedValue({ id: 'side' });
  __resetSideChatRegistryForTests();
  window.localStorage.clear();
  useLayoutStore.setState({ layout: { top: ['chat'], topFlex: {} }, run: null, sessions: new Map() });
  showing('parent');
});

it('opens it beside a parent already on screen, registers it, and never opens it by itself again', async () => {
  await open('parent');
  expect(mocks.switchToThread).not.toHaveBeenCalled();
  expect(mocks.openSideChat).toHaveBeenCalledWith(31415, 'parent');
  expect(isRegisteredSideChatId('side')).toBe(true);
  expect(onScreen()).toEqual(['side']);
  expect(useLayoutStore.getState().layout.top).toEqual(['chat', 'workspace']);
  expect(claimFirstOpen('parent', 'side', 'parent')).toBe(false);
  expect(mocks.error).not.toHaveBeenCalled();
});

it('activates a parent that is off screen first, and opens the tab in that parent’s workspace', async () => {
  showing('other');
  mocks.switchToThread.mockImplementation(async (id: string) => void (mainThreadId = id));
  await open('parent');
  expect(mocks.switchToThread).toHaveBeenCalledWith('parent');
  expect(mocks.switchToThread).toHaveBeenCalledBefore(mocks.openSideChat);
  expect(onScreen()).toEqual([]);
  useLayoutStore.getState().setActiveSession('parent');
  expect(onScreen()).toEqual(['side']);
  expect(takesKeyboard()).toBe(true);
});

it('opens the side chat of a workspace tab beside it, without switching the conversation', async () => {
  showing('other');
  await open('parent', false);
  expect(mocks.switchToThread).not.toHaveBeenCalled();
  expect(mocks.openSideChat).toHaveBeenCalledWith(31415, 'parent');
  expect(onScreen()).toEqual(['side']);
});

it('stays with the session it was asked for in when the user leaves before it is ready', async () => {
  showing('other');
  let answer!: (chat: { id: string }) => void;
  mocks.openSideChat.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { result } = renderHook(() => useOpenSideChat());
  const opening = result.current('parent', false);
  takeTurn();
  useLayoutStore.getState().setActiveSession('third');
  await act(async () => {
    answer({ id: 'side' });
    await opening;
  });
  expect(onScreen()).toEqual([]);
  useLayoutStore.getState().setActiveSession('other');
  expect(onScreen()).toEqual(['side']);
  expect(takesKeyboard()).toBe(false);
});

it('leaves the keyboard to someone who types on in the parent while it opens', async () => {
  const box = document.body.appendChild(document.createElement('textarea'));
  box.focus();
  let answer!: (chat: { id: string }) => void;
  mocks.openSideChat.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { result } = renderHook(() => useOpenSideChat());
  const opening = result.current('parent');
  fireEvent.keyDown(box, { key: 'a' });
  await act(async () => {
    answer({ id: 'side' });
    await opening;
  });
  box.remove();
  expect(onScreen()).toEqual(['side']);
  expect(takesKeyboard()).toBe(false);
});

it.each([
  ['the daemon’s reason', new Error('Parent is archived'), 'Parent is archived'],
  ['the reason of a call that failed', { code: 1, message: 'boom' }, 'boom'],
])('a failure shows %s and opens nothing', async (_name, reason, message) => {
  mocks.openSideChat.mockRejectedValue(reason);
  await open('parent');
  expect(mocks.error).toHaveBeenCalledWith('Couldn’t open the side chat', { description: message });
  expect(onScreen()).toEqual([]);
});
