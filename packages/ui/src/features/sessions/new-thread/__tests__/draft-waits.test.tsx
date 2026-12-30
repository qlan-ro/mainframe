// @vitest-environment jsdom
/** Unsent messages wait on the worker they were written for, whatever takes the person away from it. */
import {
  client,
  fill,
  flush,
  go,
  LOCAL,
  main,
  NO_PROSE,
  openDraft,
  openSession,
  PROSE,
  prose,
  REMOTE,
  SETUP,
  state,
  switchTo,
  THIRD,
  toasts,
  chatList,
  visit,
} from './draft-switch-fixture';
import { act } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Chat, DaemonTarget } from '@qlan-ro/mainframe-types';
import { sessionReferencesFor } from '@/features/chat/composer/sessions/session-reference-store';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { resetHostForTesting, setHostForTesting, type HostBridge } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { chatControllerRegistry } from '../../runtime/chat-controller-registry';

const readFiles = () => Promise.all(client.composer.getState().attachments.map(({ file }) => file!.text()));
const openSlot = () => openSession(client.threads.getState().newThreadId);

it.each([
  ['on screen', false],
  ['behind a session', true],
])('keeps a new session %s for its worker, whole, when the person goes elsewhere', async (_where, behind) => {
  await openDraft();
  await fill();
  if (behind) await openSession();
  await visit(REMOTE);
  expect(state()).toMatchObject({ main: 'chat-9', prose: NO_PROSE, items: [] });
  await openSlot();
  expect(state()).toMatchObject({ config: undefined, prose: NO_PROSE, items: [] });
  expect(toasts.info).not.toHaveBeenCalled();

  await visit(LOCAL);
  if (behind) {
    expect(main()).toBe('chat-9');
    await openSlot();
  }
  expect(state()).toMatchObject({ config: SETUP, prose: PROSE, items: ['n'] });
  expect(await readFiles()).toEqual(['my notes']);
  expect(Object.fromEntries(sessionReferencesFor(main()))).toEqual({ Prior: '/logs/prior.jsonl' });
});

it('keeps what every session holds, not only the open one, for its worker', async () => {
  const both = [{ id: 'chat-9', projectId: 'p9' } as Chat, { id: 'chat-8', projectId: 'p9' } as Chat];
  chatList.mockResolvedValue(both);
  await openDraft();
  await openSession('chat-8');
  await act(async () => client.composer.setText('to the other session'));
  await openSession();
  await fill();
  await go(REMOTE);
  // The other worker has sessions with the same ids.
  for (const id of ['chat-8', 'chat-9']) {
    await openSession(id);
    expect(state()).toMatchObject({ main: id, prose: NO_PROSE, items: [] });
  }
  expect(toasts.info).not.toHaveBeenCalled();

  // A visit that opens neither of them changes nothing.
  await go(LOCAL);
  await go(REMOTE);
  await go(LOCAL);
  await openSession('chat-8');
  expect(prose()).toEqual({ ...NO_PROSE, text: 'to the other session' });
  await openSession();
  expect(state()).toMatchObject({ prose: PROSE, items: ['n'] });
  expect(await readFiles()).toEqual(['my notes']);
});

it('keeps a message typed in a session that was created since the launch', async () => {
  const id = await openDraft();
  act(() => chatControllerRegistry.adopt(chatControllerRegistry.getOrCreate(id, 1), 'chat-9'));
  await act(async () => client.composer.setText('a follow-up'));
  await go(REMOTE);
  expect(prose()).toEqual(NO_PROSE);
  await go(LOCAL);
  await openSession();
  expect(prose()).toEqual({ ...NO_PROSE, text: 'a follow-up' });
});

it('keeps a new session for the server when its connection drops', async () => {
  const server: DaemonTarget = { ...REMOTE, id: 'ssh:alpha' };
  let drop: ((id: string) => void) | undefined;
  const personalWorkers = {
    onDisconnected: async (lost: (id: string) => void) => {
      drop = lost;
      return () => {};
    },
    list: async () => [{ workerId: 'alpha', baseUrl: server.baseUrl }],
  };
  setHostForTesting(Object.assign(new FakeHostBridge(), { personalWorkers }) as unknown as HostBridge);
  setActiveDaemon(server);
  await openDraft();
  await fill();
  await act(async () => drop!('alpha'));
  await flush();
  expect(state()).toMatchObject({ daemon: LOCAL.id, main: 'chat-9' });
  expect(toasts.error).toHaveBeenCalledWith('Lost the connection to Remote', expect.anything());

  await visit(server);
  expect(state()).toMatchObject({ config: SETUP, prose: PROSE, items: ['n'] });
  resetHostForTesting();
});

it('loses nothing to two switches in a row', async () => {
  await openDraft();
  await fill();
  await act(async () => {
    void switchTo(REMOTE);
    void switchTo(THIRD, { carry: 'written' });
  });
  await flush();
  expect(state()).toMatchObject({ daemon: THIRD.id, prose: NO_PROSE });
  await visit(LOCAL);
  expect(state()).toMatchObject({ config: SETUP, prose: PROSE, items: ['n'] });
});

it('brings a draft to a worker where another one waits, and keeps both', async () => {
  setActiveDaemon(REMOTE);
  await openDraft();
  await act(async () => client.composer.setText('started on the server'));
  await visit(LOCAL);
  await act(async () => void (await client.threads.switchToNewThread()));
  await flush();
  await act(async () => client.composer.setText('started here'));
  await go(REMOTE);
  expect(prose().text).toBe('started here');

  // Sent: the next new session is the one that waited.
  await act(async () => client.composer.setText(''));
  await openSession();
  await openSlot();
  expect(prose().text).toBe('started on the server');
});

it('drops what was written on a worker that is no longer reachable', async () => {
  await openDraft();
  await fill();
  await visit(REMOTE);
  forgetWorkers((id) => id === LOCAL.id);
  await visit(LOCAL);
  expect(state()).toMatchObject({ main: 'chat-9', prose: NO_PROSE });
});
