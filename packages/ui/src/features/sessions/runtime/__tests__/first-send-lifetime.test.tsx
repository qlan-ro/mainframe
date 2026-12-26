/** Where a first message that did not go out (C14) is kept, and until when. */
import {
  draftRow,
  flush,
  LOCAL,
  mount,
  notices,
  openDraft,
  PORT,
  press,
  prompt,
  region,
  send,
  SETUP,
  switchTo,
  text,
  UNCONFIRMED,
  type,
  unsent,
} from './sessions-runtime-fixture';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { useHeldQueue } from '@/features/chat/composer/queue/held-queue-store';
import { closeUnsentDrafts, dropUnsentOf, reopenUnsentDrafts } from '@/features/chat/composer/unsent/unsent-store';
import { archiveChat } from '@/lib/api/chats';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { resetNewThreadDraft } from '../../new-thread/reset-new-thread-draft';
import { chatControllerRegistry } from '../chat-controller-registry';
import { makeChatsRemoteAdapter } from '../chats-remote-adapter';
import { getDraftConfig, patchDraftConfig } from '../draft-config';

const create = vi.mocked(createAcpSession);
const MAYBE_SENT = 'Your message may not have been sent.';

it('follows its own session, through a switch while it is still on its way', async () => {
  mount();
  const first = await openDraft();
  await type('done');
  await send();
  const draft = await openDraft();
  expect(draft).not.toBe(first);
  let refuse!: (error: Error) => void;
  create.mockReturnValueOnce(new Promise((_resolve, reject) => (refuse = reject)));
  await type('unsent');
  await send();
  await switchTo(first);
  await type('other session');
  await act(async () => refuse(new Error('no')));
  await flush();
  expect(text()).toBe('other session');
  expect(notices()).toEqual([]);

  for (const id of [draft, first, draft]) {
    await switchTo(id);
    expect(notices()).toHaveLength(id === draft ? 1 : 0);
    expect(getDraftConfig(draft)).toEqual(SETUP);
  }
  await press('restore');
  expect(text()).toBe('unsent');
});

it('shows in the tab of its chat only', async () => {
  const { showChat } = mount();
  const id = await openDraft();
  await type('unsent in the tab');
  prompt.mockRejectedValueOnce(UNCONFIRMED);
  await send();
  const chatId = chatControllerRegistry.get(id)!.getDaemonId();
  await openDraft();
  await showChat(chatId);
  expect(screen.getByTestId(`workspace-chat-header-${chatId}`)).toBeVisible();
  expect(screen.getByTestId('side-chat-header-side-1')).toBeVisible();
  expect(notices('chat column')).toHaveLength(0);
  expect(notices('side chat')).toHaveLength(0);
  expect(notices('tab')[0]).toHaveTextContent(MAYBE_SENT);
  await act(async () => fireEvent.click(region('tab').getByTestId('composer-unsent-restore')));
  expect(notices('tab')).toHaveLength(0);
  expect(region('tab').getByTestId('chat-composer-input')).toHaveValue('unsent in the tab');
});

it('waits for its own daemon, and for the next draft there', async () => {
  mount();
  const id = await openDraft();
  create.mockRejectedValueOnce(new Error('no'));
  await type('unsent');
  await send();
  act(() => {
    closeUnsentDrafts();
    setActiveDaemon({ ...LOCAL, id: 'remote-1', kind: 'remote' });
    reopenUnsentDrafts(id);
  });
  expect(notices()).toEqual([]);
  act(() => {
    setActiveDaemon(LOCAL);
    reopenUnsentDrafts(id);
  });
  expect(notices()).toHaveLength(1);
});

it.each<[string, (id: string) => void, string[]]>([
  ['New keeps', resetNewThreadDraft, ['The new session was closed before it started.']],
  ['Discard drops', () => draftRow().onDiscard(), []],
])('%s it when its session is created too late', async (_what, leave, reasons) => {
  mount();
  const id = await openDraft();
  let answer!: (chat: Chat) => void;
  create.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await type('unsent');
  await send();
  act(() => leave(id));
  await act(async () => answer({ id: 'late' } as Chat));
  await flush();
  expect(archiveChat).toHaveBeenCalledWith(PORT, 'late', false);
  expect(prompt).not.toHaveBeenCalled();
  expect(unsent().map(({ failure }) => failure?.reason)).toEqual(reasons);
});

it.each<[string, (chatId: string) => unknown]>([
  ['is archived', (chatId) => makeChatsRemoteAdapter(PORT).archive(chatId)],
  ['is deleted', (chatId) => makeChatsRemoteAdapter(PORT).delete(chatId)],
  ['ends', dropUnsentOf],
])('goes when its session %s, and a later failure does not bring it back', async (_what, end) => {
  mount();
  await openDraft();
  let refuse!: (error: unknown) => void;
  prompt.mockReturnValueOnce(new Promise((_resolve, reject) => (refuse = reject)));
  await type('unsent');
  await send();
  await act(async () => end(unsent()[0]!.threadId));
  expect(unsent()).toEqual([]);
  await act(async () => refuse(UNCONFIRMED));
  await flush();
  expect(unsent()).toEqual([]);
});

it('returns a message a Stop took back to its own session, and not to the draft opened next', async () => {
  const { showChat } = mount();
  const id = await openDraft();
  await type('initial message');
  await send();
  const chatId = chatControllerRegistry.get(id)!.getDaemonId();
  const held = { chatId, uuid: 'held', messageId: 'held', content: 'queued', timestamp: new Date().toISOString() };
  act(() => useHeldQueue.getState().hold(chatId, held, { temporary: true }));
  await showChat();
  const column = region('chat column');
  await waitFor(() => expect(column.getByTestId('chat-composer-input')).toHaveValue('queued'));
  await openDraft();
  expect(column.getByTestId('chat-composer-input')).toHaveValue('');
});

it('removing a failed task message leaves the next draft unrelated', async () => {
  mount();
  const id = await openDraft();
  act(() =>
    patchDraftConfig(id, {
      taskKey: 'todo:t3',
      task: { title: 'Clock', prompt: 'Check the clock', accepted: async () => {} },
    }),
  );
  create.mockRejectedValueOnce(new Error('offline'));
  await type('Check the time zone');
  await send();
  expect(getDraftConfig(id)?.taskKey).toBe('todo:t3');
  await press('discard');
  expect(getDraftConfig(id)?.taskKey).toBeUndefined();
  await type('Update the changelog');
  await send();
  expect(notices()).toEqual([]);
});
