/**
 * On a draft's first send two seams create its chat: our `onNew`, and the thread list's `initialize` that
 * assistant-ui drives. Each `createAcpSession` answers with a new id, so a second create shows as an orphan too.
 */
import { aui, flush, mount, openDraft, PORT, promptRequests } from './sessions-runtime-fixture';
import { act } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getChat } from '@/lib/api/chats';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { chatControllerRegistry } from '../chat-controller-registry';
import { makeChatsRemoteAdapter } from '../chats-remote-adapter';

const append = (text: string) => aui().threads.thread('main').append(text);
const initialize = () => aui().threads.item('main').initialize();
const promptedChats = () => promptRequests().map(({ sessionId }) => sessionId);

async function firstSend(run: () => unknown = () => Promise.all([append('hello'), initialize()])) {
  mount();
  const localId = await openDraft();
  await act(async () => void (await run()));
  await flush();
  return { localId, remoteId: aui().threads.item({ id: localId }).getState().remoteId! };
}

it.each<[string, () => unknown]>([
  ['at once', () => Promise.all([append('hello'), initialize()])],
  ['the list first', async () => (await initialize(), append('hello'))],
  ['the send first', async () => (await append('hello'), initialize())],
])('creates one chat when both seams fire, %s, and sends to it', async (_order, run) => {
  const { localId, remoteId } = await firstSend(run);
  expect(localId).toMatch(/^__LOCALID_/);
  expect(remoteId).toMatch(/^chat-/);
  expect(promptedChats()).toEqual([remoteId]);
  // #275: the router switches onto the daemon id, which must find the controller holding the message.
  const controller = chatControllerRegistry.get(localId)!;
  expect(controller.getThreadId()).toBe(localId);
  expect(controller.getDaemonId()).toBe(remoteId);
  expect(chatControllerRegistry.get(remoteId)).toBe(controller);
  expect(await makeChatsRemoteAdapter(PORT).initialize(localId)).toEqual({ remoteId, externalId: undefined });
  expect(createAcpSession).toHaveBeenCalledTimes(1);
});

it.each([false, true])('loads and sends after offload with a preexisting controller: %s', async (preexisting) => {
  const { localId, remoteId } = await firstSend();
  const original = chatControllerRegistry.get(localId);
  await act(async () => {
    await aui().threads.switchToNewThread();
    aui().threads.item({ id: localId }).detach();
  });
  chatControllerRegistry.dispose(remoteId);
  expect(chatControllerRegistry.get(localId)).toBeUndefined();
  const existing = preexisting ? chatControllerRegistry.getOrCreate(remoteId, PORT) : undefined;
  vi.mocked(getChat).mockClear();
  await act(async () => void (await aui().threads.switchToThread(localId)));
  await flush();

  const reopened = chatControllerRegistry.get(localId);
  expect(reopened).not.toBe(original);
  expect(reopened === existing).toBe(preexisting);
  expect(reopened?.hasRemoteId()).toBe(true);
  expect(reopened?.getDaemonId()).toBe(remoteId);
  expect(getChat).toHaveBeenCalledWith(PORT, remoteId);

  await act(async () => append('follow-up'));
  expect(createAcpSession).toHaveBeenCalledTimes(1);
  expect(promptedChats()).toEqual([remoteId, remoteId]);
});
