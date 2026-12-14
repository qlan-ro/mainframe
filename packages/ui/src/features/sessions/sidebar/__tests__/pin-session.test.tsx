/** Pin and Unpin from the sidebar, over the real sessions runtime and a fake daemon that keeps each chat's pin (#627). */
import { aui, flush, mount, openDraft, send, switchTo, type } from '../../runtime/__tests__/sessions-runtime-fixture';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { SidebarProvider } from '@/components/ui/sidebar';
import { createChat, getChat, listChats, pinChat } from '@/lib/api/chats';
import { SessionSidebar } from '../../SessionSidebar';

const daemon = new Map<string, Chat>();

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
  daemon.clear();
  vi.mocked(listChats).mockImplementation(async () => [...daemon.values()]);
  vi.mocked(getChat).mockImplementation(async (_port, id) => daemon.get(id) ?? Promise.reject(new Error('404')));
  vi.mocked(createChat).mockImplementation(async () => save('chat-new'));
  vi.mocked(pinChat).mockImplementation(async (_port, id, pinned) => {
    const chat = daemon.get(id);
    if (chat == null) throw new Error(`404: no chat ${id}`);
    return save(id, { ...chat, pinned });
  });
});

const sidebar = (
  <SidebarProvider>
    <SessionSidebar />
  </SidebarProvider>
);

const reload = async () => {
  await act(async () => void (await aui().threads.reload()));
  await flush();
};

/** The group a chat's row sits under, by the nearest header above it. */
function groupOf(title: string): string | null {
  const rows = screen.queryAllByTestId('sessions-row').filter((row) => within(row).queryByText(title));
  if (rows.length !== 1) return rows.length === 0 ? null : `listed ${rows.length} times`;
  // The first group's label is the section's parked header; the rest head their own rows.
  const headers = [screen.getByTestId('sessions-section-jump'), ...screen.queryAllByTestId(/^sessions-group-header-/)];
  const above = headers.filter((h) => h.compareDocumentPosition(rows[0]!) & Node.DOCUMENT_POSITION_FOLLOWING);
  return above[above.length - 1]?.textContent ?? null;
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
    'a fork, leaving its unpinned parent in Today',
    async () => void (save('chat-parent'), save('chat-fork', { parentChatId: 'chat-parent' }), await reload()),
    'chat-fork',
  ],
])('pins and unpins %s', async (_case, arrange, chatId) => {
  mount(sidebar);
  await flush();
  await arrange();
  expect(groupOf(chatId)).toBe('Today');

  await clickPin(chatId, 'Pin');
  expect(pinChat).toHaveBeenLastCalledWith(expect.anything(), chatId, true);
  expect(groupOf(chatId)).toBe('Pinned');
  if (daemon.has('chat-parent')) expect(groupOf('chat-parent')).toBe('Today');

  save('chat-other');
  await reload();
  await switchTo('chat-other');
  await switchTo(
    aui()
      .threads.getState()
      .threadItems.find((t) => t.remoteId === chatId)!.id,
  );
  await reload();
  expect(groupOf(chatId)).toBe('Pinned');

  await clickPin(chatId, 'Unpin');
  expect(pinChat).toHaveBeenLastCalledWith(expect.anything(), chatId, false);
  expect(groupOf(chatId)).toBe('Today');
});
