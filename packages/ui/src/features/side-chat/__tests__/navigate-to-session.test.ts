// @vitest-environment jsdom
/** Which ids are side chats, and where a request to open one lands: its parent, with the side chat's tab in front. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { useLayoutStore } from '@/store/layout';
import { navigateToSession } from '../navigate-to-session';
import {
  __resetSideChatRegistryForTests,
  isSideChat,
  recordSideChatsFromList,
  unregisterSideChat,
} from '../side-chat-ids';

const chat = (fields: Partial<Chat>) => ({ temporary: false, ...fields }) as Chat;
const sideChat = chat({ id: 'side', temporary: true, parentChatId: 'parent' });

beforeEach(() => {
  __resetSideChatRegistryForTests();
  window.localStorage.clear();
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: null,
  });
});

/** The thread switched to, and the front tab of its workspace once it is on screen. */
async function navigate(id: string, getChat: () => Promise<Chat>) {
  const switchToThread = vi.fn(async (_id: string) => true);
  expect(await navigateToSession(id, { isCurrent: () => true, switchToThread, getChat })).toBe(true);
  expect(switchToThread).toHaveBeenCalledTimes(1);
  const thread = switchToThread.mock.calls[0]![0] as string;
  useLayoutStore.getState().setActiveSession(thread);
  const { layout, run } = useLayoutStore.getState();
  return { thread, front: layout.top.includes('workspace') ? run?.panes[0]?.active : undefined };
}

it('tells a side chat from a plain temporary chat and from a fork', () => {
  expect(isSideChat(sideChat)).toBe(true);
  expect(isSideChat({ temporary: true, parentChatId: null })).toBe(false);
  expect(isSideChat({ temporary: true })).toBe(false);
  expect(isSideChat({ temporary: false, parentChatId: 'parent' })).toBe(false);
});

it('lands on the parent of a side chat the list reported, asking the daemon only once it is unregistered', async () => {
  const getChat = vi.fn().mockResolvedValue(chat({ id: 'side' }));
  recordSideChatsFromList([chat({ id: 'parent', sideChatId: 'side' }), chat({ id: 'other', sideChatId: null })]);
  expect(await navigate('side', getChat)).toEqual({ thread: 'parent', front: 'chat-side' });
  expect(getChat).not.toHaveBeenCalled();

  unregisterSideChat('side');
  await navigate('side', getChat);
  expect(getChat).toHaveBeenCalledExactlyOnceWith('side');
});

it.each([
  ['the parent when the daemon says it is a side chat', async () => sideChat, 'parent', 'chat-side'],
  ['the chat itself when it is a regular one', async () => chat({ id: 'side' }), 'side', undefined],
  ['the id itself when the daemon cannot answer', () => Promise.reject(new Error('not found')), 'side', undefined],
])('sends an unregistered id to %s', async (_name, getChat, thread, front) => {
  expect(await navigate('side', getChat)).toEqual({ thread, front });
});

it('opens nothing, and says so, when something else was picked while the daemon was asked', async () => {
  const switchToThread = vi.fn(async () => true);
  let picked = false;
  const getChat = async () => {
    picked = true;
    return sideChat;
  };
  expect(await navigateToSession('side', { isCurrent: () => !picked, switchToThread, getChat })).toBe(false);
  expect(switchToThread).not.toHaveBeenCalled();
  expect(useLayoutStore.getState().sessions.size).toBe(0);
});

it.each([
  ['fails', () => Promise.reject(new Error('not found'))],
  ['is overtaken', async () => false],
])('says that nothing opened when the switch %s', async (_what, switchToThread) => {
  const getChat = async () => chat({ id: 'plain' });
  expect(await navigateToSession('plain', { isCurrent: () => true, switchToThread, getChat })).toBe(false);
});
