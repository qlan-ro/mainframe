// @vitest-environment jsdom
/** A draft the person sends to another worker (C14). `draft-waits.test.tsx` has the ones that stay. */
import { add } from '@/features/chat/outbox/__tests__/outbox-kit';
import { recordsOf, useOutbox } from '@/features/chat/outbox/outbox';
import {
  client,
  codeNote,
  fill,
  go,
  LOCAL,
  main,
  NO_PROSE,
  openDraft,
  openSession,
  PROSE,
  REMOTE,
  SETUP,
  state,
  toasts,
  undo,
  chatList,
} from './draft-switch-fixture';
import { act } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { sessionReferencesFor } from '@/features/chat/composer/sessions/session-reference-store';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { chatControllerRegistry } from '../../runtime/chat-controller-registry';
import { setDraftConfig, type DraftCfg } from '../../runtime/draft-config';
import { createForLocal, isCreatePending } from '../../runtime/new-thread-coordinator';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { startDraftGeneration } from '../draft-generation';

it('takes prose, quotes and files along, says what it left, and Undo brings it all back', async () => {
  const before = await openDraft();
  await fill();
  await go(REMOTE);
  expect(main()).toMatch(/^__LOCALID_/);
  expect(main()).not.toBe(before);
  expect(state()).toMatchObject({ daemon: REMOTE.id, config: undefined, prose: PROSE, items: [] });
  expect(sessionReferencesFor(main()).size).toBe(0);
  expect(toasts.info).toHaveBeenCalledExactlyOnceWith(
    'Draft changed',
    expect.objectContaining({
      description: 'Removed 1 code note and 1 session mention',
      action: expect.objectContaining({ label: 'Undo' }),
    }),
  );

  // What was written since comes back too.
  await act(async () => client.composer.setText('compare @Prior, carefully'));
  await undo();
  expect(state()).toMatchObject({
    daemon: LOCAL.id,
    config: SETUP,
    prose: { ...PROSE, text: 'compare @Prior, carefully' },
    items: ['n'],
  });
  expect(Object.fromEntries(sessionReferencesFor(main()))).toEqual({ Prior: '/logs/prior.jsonl' });
  expect(useNewThreadReady.getState().isReady(main())).toBe(true);
});

it('offers Undo when only checkout-bound content was left behind', async () => {
  const id = await openDraft();
  act(() => useDraftContent.getState().add(id, [codeNote('bound only')]));
  await go(REMOTE);
  expect(state()).toMatchObject({ prose: NO_PROSE, items: [] });
  expect(toasts.info).toHaveBeenCalledWith(
    'Draft changed',
    expect.objectContaining({ description: 'Removed 1 code note' }),
  );
  await undo();
  expect(state()).toMatchObject({ daemon: LOCAL.id, items: ['bound only'] });
});

const TUNING = { permissionMode: 'default', planMode: false, effort: null, fast: false, ultracode: false } as const;
const REMOTE_SETUP: DraftCfg = { ...SETUP, ...TUNING, projectId: 'remote-project', adaptiveThinking: false };

it.each<[string, (id: string) => unknown]>([
  [
    'is being sent',
    (id) => {
      vi.mocked(createAcpSession).mockReturnValueOnce(new Promise(() => {}));
      void createForLocal(id, 1);
      expect(isCreatePending(id)).toBe(true);
    },
  ],
  ['became a session', (id) => chatControllerRegistry.getOrCreate(id, 1).setRemoteId('created-chat')],
  ['was replaced in its slot', (id) => act(() => startDraftGeneration(id))],
  [
    'went back to its daemon by hand',
    async () => {
      await go(LOCAL);
      act(() => setDraftConfig(main(), { ...SETUP, projectId: 'p2' }));
    },
  ],
])('refuses an Undo once the carried draft %s', async (_what, then) => {
  await openDraft();
  await fill();
  await go(REMOTE);
  const id = main();
  act(() => setDraftConfig(id, REMOTE_SETUP));
  await then(id);
  const before = state();
  await undo();
  expect(state()).toEqual(before);
  expect(toasts.info).toHaveBeenLastCalledWith('Nothing to undo', expect.anything());
  chatControllerRegistry.dispose(id);
});

it('opens the last session as ever when there was nothing to bring', async () => {
  await openDraft();
  await go(REMOTE);
  expect(main()).toBe('chat-9');
  expect(toasts.info).not.toHaveBeenCalled();
});

it('undoes the move of a draft that another session covers', async () => {
  await openDraft();
  await fill();
  await go(REMOTE);
  await openSession();
  await undo();
  expect(state()).toMatchObject({ daemon: LOCAL.id, config: SETUP, prose: PROSE, items: ['n'] });
});

it('leaves a draft alone when its own daemon is chosen again', async () => {
  const id = await openDraft();
  await fill();
  await go(LOCAL);
  expect(main()).toBe(id);
  expect(state()).toMatchObject({ config: SETUP, prose: PROSE, items: ['n'] });
  expect(toasts.info).not.toHaveBeenCalled();
});

it('leaves an unsent message on its daemon, for the draft opened on return', async () => {
  chatList.mockResolvedValue([]);
  const id = await openDraft();
  act(() => {
    const draft = { text: 'unsent', items: [], attachments: [], references: {} };
    add({ chat: id, draft, state: 'failed', reason: 'no' });
  });
  const owner = () => useOutbox.getState().records[0]!.chat;
  await go(REMOTE);
  expect(owner()).not.toBe(main());
  await go(LOCAL);
  expect(main()).not.toBe(id);
  expect(owner()).toBe(main());
});

const written = (text: string) => ({ text, items: [], attachments: [], references: {} });

it('takes along what the outbox put in the message box, so that a restart finds it on the new worker', async () => {
  const draft = await openDraft();
  add({ chat: draft, state: 'placed', temporary: false, setup: SETUP, draft: written('compare @Prior') });
  await fill();
  await go(REMOTE);
  expect(useOutbox.getState().records).toMatchObject([
    { worker: REMOTE.id, chat: main(), state: 'placed', setup: undefined, draft: { text: 'compare @Prior' } },
  ]);
  expect(toasts.info).toHaveBeenCalledOnce();
  await undo();
  expect(useOutbox.getState().records).toMatchObject([{ worker: LOCAL.id, chat: main(), state: 'placed' }]);
});

it('says that a message that did not go in waits on the worker it was written for', async () => {
  const draft = await openDraft();
  add({ chat: draft, state: 'failed', temporary: false, setup: SETUP, draft: written('water the ferns') });
  await act(async () => client.composer.setText('something else'));
  await go(REMOTE);
  expect(toasts.info).toHaveBeenCalledWith('A message that wasn’t sent stays on Local', expect.anything());
  expect(recordsOf(main())).toEqual([]);
  await go(LOCAL);
  expect(recordsOf(main())).toMatchObject([{ state: 'failed', draft: { text: 'water the ferns' } }]);
});
