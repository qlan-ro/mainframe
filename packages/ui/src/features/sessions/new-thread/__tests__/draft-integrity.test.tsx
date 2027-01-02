import {
  client,
  codeNote,
  flush,
  go,
  LOCAL,
  main,
  openDraft,
  openSession,
  REMOTE,
  SETUP,
  THIRD,
  undo,
  visit,
} from './draft-switch-fixture';
import { createRef, useImperativeHandle } from 'react';
import { useOpenNewThreadDraft } from '../use-open-new-thread-draft';
import { act } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { chatExists } from '@/lib/api/chats';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { onDisk } from '@/features/chat/outbox/__tests__/outbox-kit';
import { holdMove, releaseMove } from '@/features/chat/outbox/move-records';
import { readAll } from '@/features/chat/outbox/disk';
import { saveRestartDrafts } from '@/features/chat/runtime/restart-drafts';
import {
  noteSessionKey,
  typedNotesOf,
  usePendingNotesStore,
} from '@/features/editor/inline-comments/pending-notes-store';
import { getDraftConfig, patchDraftConfig, setDraftConfig } from '../../runtime/draft-config';
import { SessionListRouter } from '../../ws/session-list-router';
import { daemonWs } from '@/lib/daemon/ws-client';
import { moveDraft } from '../move-draft';
import { rescopeNewThreadDraft } from '../reset-new-thread-draft';
import { keepUnsent } from '../unsent-in-chat';

const open = createRef<ReturnType<typeof useOpenNewThreadDraft>>();
function NewSession() {
  const start = useOpenNewThreadDraft();
  useImperativeHandle(open, () => start);
  return null;
}

it('keeps private text private and offers the unfinished comment back when New reuses a written slot', async () => {
  const id = await openDraft(<NewSession />);
  act(() => patchDraftConfig(id, { temporary: true }));
  await type('private here');
  write('pending here');
  await act(async () => open.current!({}));
  act(() => setDraftConfig(id, { ...SETUP, projectId: 'p2' }));
  expect(() => act(() => void saveRestartDrafts())).toThrow();
  expect(onDisk()).not.toContain('private here');
  await undo();
  expect(getDraftConfig(id)).toMatchObject({ projectId: 'p1', temporary: true });
  expect(typedNotesOf(id)).toMatchObject([{ text: 'pending here' }]);
});

const write = (text: string, id = 'unfinished') =>
  act(() => {
    const { filePath, lineContent, startLine, endLine } = codeNote('');
    usePendingNotesStore
      .getState()
      .put(noteSessionKey(main(), 'p1'), { id, filePath, lineContent, startLine, endLine, text });
  });
const type = (text: string) => act(async () => client.composer.setText(text));
const save = () => act(() => void saveRestartDrafts());
const attach = (name: string) =>
  act(async () => client.composer.addAttachment(new File(['abc'], name, { type: 'text/plain' })));

beforeEach(() => {
  usePendingNotesStore.setState({ bySession: {} });
});

it('erases an existing copy as soon as Temporary is selected, including on page hide', async () => {
  await openDraft();
  await type('ordinary');
  save();
  expect(onDisk()).toContain('ordinary');
  act(() => patchDraftConfig(main(), { temporary: true }));
  expect(onDisk()).not.toContain('ordinary');
  await type('private');
  act(() => void window.dispatchEvent(new Event('pagehide')));
  expect(onDisk()).not.toContain('private');
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  hidden.mockRestore();
  expect(onDisk()).not.toContain('private');
});

it('refuses restart while a private draft is being initialized for another project', async () => {
  const id = await openDraft();
  act(() => patchDraftConfig(id, { temporary: true }));
  await type('private');
  act(() => moveDraft(id, getDraftConfig(id), { projectId: 'p2' }, () => rescopeNewThreadDraft(id)));
  expect(() => saveRestartDrafts()).toThrow();
  expect(onDisk()).not.toContain('private');
});

it('leaves the unfinished note in its original project and Undo brings it back', async () => {
  const id = await openDraft();
  write('pending in A');
  await type('for B');
  const to = { ...SETUP, projectId: 'p2' };
  act(() => moveDraft(id, SETUP, to, () => setDraftConfig(id, to)));
  save();
  expect(onDisk()).not.toContain('pending in A');
  await undo();
  expect(getDraftConfig(id)).toEqual(SETUP);
  expect(typedNotesOf(id)).toMatchObject([{ text: 'pending in A' }]);
});

it('forgets pending comments with their worker', async () => {
  const id = await openDraft();
  write('private to this worker');
  act(() => forgetWorkers((worker) => worker === LOCAL.id));
  expect(typedNotesOf(id)).toEqual([]);
});

it('does not save a deleted chat again from its composer or editor', async () => {
  await openDraft();
  await openSession();
  write('gone');
  act(() => useDraftContent.getState().add(main(), [codeNote('gone too')]));
  vi.mocked(chatExists).mockResolvedValueOnce(false);
  const router = new SessionListRouter(daemonWs, {
    onChatsNamed: () => {},
    onChatUpdated: () => {},
  });
  const [send] = vi.mocked(daemonWs.onEvent).mock.lastCall!;
  await act(async () => send({ type: 'chat.ended', chatId: main() }));
  await flush();
  router.dispose();
  save();
  expect(onDisk()).not.toContain('gone');
  expect(typedNotesOf(main())).toEqual([]);
});

it('parks a linked task even without typing and saves it for its own worker', async () => {
  await openDraft();
  act(() => patchDraftConfig(main(), { taskKey: 'todo:1', task: { title: 'Ferns', prompt: 'Water the ferns' } }));
  await visit(REMOTE);
  save();
  expect(readAll()).toMatchObject([{ worker: LOCAL.id, setup: { taskKey: 'todo:1' } }]);
});

it('saves pending comments and the latest edit of an added comment on an inactive worker', async () => {
  await openDraft();
  act(() => useDraftContent.getState().add(main(), [codeNote('before edit')]));
  write('after edit', draftItemsOf(main())[0]!.id);
  write('still typing');
  await visit(REMOTE);
  save();
  expect(onDisk()).toContain('still typing');
  expect(onDisk()).toContain('after edit');
  expect(onDisk()).not.toContain('before edit');
});

it('blocks restart when a move has reserved an earlier version of an unfinished comment', async () => {
  const id = await openDraft();
  write('before move');
  act(() => void keepUnsent(id));
  holdMove('moving', { workerId: LOCAL.id, chatId: id });
  try {
    write('after move');
    expect(() => saveRestartDrafts()).toThrow();
  } finally {
    releaseMove('moving');
  }
});

it('keeps both waiting sessions with only a file, once each across repeated saves', async () => {
  await openDraft();
  act(() => useDraftContent.getState().clear(main()));
  await attach('one.txt');
  await visit(REMOTE);
  await act(async () => void (await client.threads.switchToNewThread()));
  await flush();
  act(() => setDraftConfig(main(), SETUP));
  await attach('two.txt');
  await go(LOCAL);
  act(() => setDraftConfig(main(), SETUP));
  await visit(THIRD);
  save();
  save();
  expect(
    readAll()
      .flatMap((r) => r.lost ?? [])
      .sort(),
  ).toEqual(['one.txt', 'two.txt']);
});
