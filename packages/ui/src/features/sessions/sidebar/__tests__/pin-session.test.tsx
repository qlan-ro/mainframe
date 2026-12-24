/** Pin and Unpin from the sidebar, over the real sessions runtime and a fake daemon that keeps each chat's pin (#627). */
import {
  aui,
  flush,
  mount,
  openDraft,
  send,
  switchTo,
  toast,
  type,
} from '../../runtime/__tests__/sessions-runtime-fixture';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { SidebarProvider } from '@/components/ui/sidebar';
import { getChat, listChats, pinChat } from '@/lib/api/chats';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { resetSessionListLoadState } from '../../runtime/list-load-state';
import { SessionSidebar } from '../../SessionSidebar';

const daemon = new Map<string, Chat>();
const NEWEST = 'chat-newest';

interface Deferred {
  resolve: () => void;
  reject: (error: Error) => void;
}

function save(id: string, patch: Partial<Chat> = {}): Chat {
  const chat = {
    id,
    projectId: 'p1',
    adapterId: 'claude',
    title: id,
    status: 'active',
    displayStatus: 'idle',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    pinned: false,
    ...patch,
  } as Chat;
  daemon.set(id, chat);
  return chat;
}

beforeEach(() => {
  // NEWEST is an hour ahead: after 23:00 that is tomorrow, and the sidebar lists it under Earlier.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 15, 12) });
  daemon.clear();
  save(NEWEST, { updatedAt: new Date(Date.now() + 3_600_000).toISOString() });
  vi.mocked(listChats).mockImplementation(async () => [...daemon.values()]);
  vi.mocked(getChat).mockImplementation(async (_port, id) => daemon.get(id) ?? Promise.reject(new Error('404')));
  vi.mocked(createAcpSession).mockImplementation(async () => save('chat-new'));
  vi.mocked(pinChat).mockImplementation(async (_port, id, pinned) => {
    const chat = daemon.get(id);
    if (chat == null) throw new Error(`404: no chat ${id}`);
    return save(id, { ...chat, pinned });
  });
});

afterEach(() => void vi.useRealTimers());

const sidebar = (
  <SidebarProvider>
    <SessionSidebar />
  </SidebarProvider>
);

const reload = async () => {
  await act(async () => void (await aui().threads.reload()));
  await flush();
};

/** Where a chat sits in its project: pinned chats come before NEWEST, which is unpinned and always the freshest. */
function placeOf(title: string): string {
  const rows = screen.queryAllByTestId('sessions-row');
  const at = (text: string) => rows.flatMap((row, index) => (within(row).queryByText(text) ? [index] : []));
  const [mine, newest] = [at(title), at(NEWEST)];
  if (mine.length !== 1 || newest.length !== 1) return `listed ${mine.length} times, ${NEWEST} ${newest.length} times`;
  return mine[0]! < newest[0]! ? 'pinned' : 'recent';
}

async function clickPin(title: string, label: 'Pin' | 'Unpin') {
  const row = screen.getAllByTestId('sessions-row').find((r) => within(r).queryByText(title))!;
  fireEvent.mouseEnter(row);
  const action = within(row).getByTestId('sessions-row-action-pin');
  expect(action).toHaveAttribute('aria-label', label);
  const selected = aui().threads.getState().mainThreadId;
  await act(async () => fireEvent.click(action));
  await flush();
  expect(aui().threads.getState().mainThreadId).toBe(selected);
}

const rowIdOf = (chatId: string) =>
  aui()
    .threads.getState()
    .threadItems.find((t) => t.remoteId === chatId)!.id;

async function startNewChat() {
  await openDraft();
  await type('hello');
  await send();
  await reload();
}

it.each([
  ['a chat created in this app run', startNewChat, 'chat-new'],
  ['a saved chat', async () => void (save('chat-saved'), await reload()), 'chat-saved'],
  [
    'a fork, leaving its unpinned parent in place',
    async () => void (save('chat-parent'), save('chat-fork', { parentChatId: 'chat-parent' }), await reload()),
    'chat-fork',
  ],
])('pins and unpins %s', async (_case, arrange, chatId) => {
  mount(sidebar);
  await flush();
  await arrange();
  expect(placeOf(chatId)).toBe('recent');

  await clickPin(chatId, 'Pin');
  expect(pinChat).toHaveBeenLastCalledWith(expect.anything(), chatId, true);
  expect(placeOf(chatId)).toBe('pinned');
  if (daemon.has('chat-parent')) expect(placeOf('chat-parent')).toBe('recent');

  save('chat-other');
  await reload();
  await switchTo('chat-other');
  expect(placeOf(chatId)).toBe('pinned');
  await switchTo(rowIdOf(chatId));
  expect(placeOf(chatId)).toBe('pinned');

  // What a turn changes on the daemon copy, short of the pin.
  save(chatId, { ...daemon.get(chatId), updatedAt: new Date(Date.now() + 60_000).toISOString(), totalCost: 0.42 });
  await reload();
  expect(placeOf(chatId)).toBe('pinned');
  save(chatId, { ...daemon.get(chatId), displayStatus: 'working', isRunning: true });
  await reload();
  expect(placeOf(chatId)).toBe('pinned');

  await clickPin(chatId, 'Unpin');
  expect(pinChat).toHaveBeenLastCalledWith(expect.anything(), chatId, false);
  expect(placeOf(chatId)).toBe('recent');
});

const lastAction = (notice: typeof toast.error) =>
  (notice.mock.lastCall![1] as { action: { onClick: () => void } }).action;

it.each([
  ['Pin', true, 'Couldn’t pin the chat', 'recent'],
  ['Unpin', false, 'Couldn’t unpin the chat', 'pinned'],
] as const)('%s that the daemon rejects stays put, says so and retries', async (label, pinned, title, place) => {
  save('chat-saved', { pinned: !pinned });
  mount(sidebar);
  await flush();
  vi.mocked(pinChat).mockRejectedValueOnce(new Error('HTTP 500: sqlite busy'));

  await clickPin('chat-saved', label);
  expect(placeOf('chat-saved')).toBe(place);
  expect(toast.warning).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(toast.error).toHaveBeenCalledWith(title, {
    id: 'pin-chat-chat-saved',
    description: 'The change wasn’t saved. Check that Mainframe is connected, then try again.',
    action: { label: 'Try again', keepOpen: true, onClick: expect.any(Function) },
  });

  await act(async () => lastAction(toast.error).onClick());
  await flush();
  expect(placeOf('chat-saved')).toBe(place === 'recent' ? 'pinned' : 'recent');
  expect(toast.dismissIfActive).toHaveBeenCalledWith('pin-chat-chat-saved');
  expect(toast.error).toHaveBeenCalledTimes(1);
});

it('a pin saved before the list fails to refresh is reported as saved, never as failed', async () => {
  save('chat-saved');
  mount(sidebar);
  await flush();
  vi.mocked(listChats).mockRejectedValueOnce(new TypeError('Failed to fetch'));

  await clickPin('chat-saved', 'Pin');
  expect(daemon.get('chat-saved')!.pinned).toBe(true);
  expect(toast.error).not.toHaveBeenCalled();
  expect(toast.warning).toHaveBeenCalledTimes(1);
  expect(toast.warning).toHaveBeenCalledWith('Chat pinned', {
    id: 'pin-chat-chat-saved',
    description: 'The chat list didn’t refresh, so the chat may still show in its old group.',
    action: { label: 'Refresh', keepOpen: true, onClick: expect.any(Function) },
  });

  await act(async () => lastAction(toast.warning).onClick());
  await flush();
  expect(placeOf('chat-saved')).toBe('pinned');
  expect(toast.dismissIfActive).toHaveBeenCalledWith('pin-chat-chat-saved');
  expect(toast.warning).toHaveBeenCalledTimes(1);
  expect(toast.error).not.toHaveBeenCalled();
});

it.each([
  ['fails', (list: Deferred) => list.reject(new TypeError('Failed to fetch')), 'warns'],
  ['is dropped by a daemon switch', () => resetSessionListLoadState(), 'clears'],
] as const)(
  'a pin waits out a newer list refresh, and its notice follows when that one %s',
  async (_case, end, notice) => {
    save('chat-saved');
    mount(sidebar);
    await flush();
    const lists: Deferred[] = [];
    vi.mocked(listChats).mockImplementation(
      () => new Promise((resolve, reject) => void lists.push({ resolve: () => resolve([...daemon.values()]), reject })),
    );

    await clickPin('chat-saved', 'Pin');
    act(() => void aui().threads.reload());
    await flush();
    expect(lists).toHaveLength(2);
    lists[0]!.resolve();
    await flush();
    expect(toast.dismissIfActive).not.toHaveBeenCalled();

    await act(async () => end(lists[1]!));
    await flush();
    expect(toast.warning).toHaveBeenCalledTimes(notice === 'warns' ? 1 : 0);
    expect(toast.dismissIfActive).toHaveBeenCalledTimes(notice === 'warns' ? 0 : 1);
  },
);
