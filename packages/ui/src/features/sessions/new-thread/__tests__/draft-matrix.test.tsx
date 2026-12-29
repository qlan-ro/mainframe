import {
  client,
  fill,
  flush,
  go,
  LOCAL,
  main,
  openDraft,
  openSession,
  REMOTE,
  SETUP,
  toasts,
  undo,
  visit,
} from './draft-switch-fixture';
import { createRef, useImperativeHandle } from 'react';
import { act } from '@testing-library/react';
import { expect, it } from 'vitest';
import { chosenFileFor, useFileReferences } from '@/features/chat/file-reference/file-reference-store';
import { referenceId } from '@/features/chat/composer/draft-content/compose-message';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { sessionReferencesFor } from '@/features/chat/composer/sessions/session-reference-store';
import {
  noteSessionKey,
  typedNotesOf,
  usePendingNotesStore,
} from '@/features/editor/inline-comments/pending-notes-store';
import { saveRestartDrafts } from '@/features/chat/runtime/restart-drafts';
import { readAll } from '@/features/chat/outbox/disk';
import { useTaskStart } from '@/features/tasks/use-task-start';
import { makeChatsRemoteAdapter } from '../../runtime/chats-remote-adapter';
import { getDraftConfig, patchDraftConfig, setDraftConfig } from '../../runtime/draft-config';
import { archiveAfterUndo } from '../../sidebar/undo-archive';
import { moveDraft } from '../move-draft';

const stays = 'stays',
  goes = 'goes along',
  left = 'named as left behind',
  erased = 'erased';
const matrix = {
  //                      text  quote  note  capture pending edit  upload session file   task  note on upload, on file
  'change project': [goes, goes, left, left, left, left, goes, left, left, left, goes, left],
  'folder disappears': [goes, goes, left, left, left, left, goes, left, left, stays, goes, left],
  'switch back': [stays, stays, stays, stays, stays, stays, stays, stays, stays, stays, stays, stays],
  'start task': [stays, stays, stays, stays, stays, stays, stays, stays, stays, stays, stays, stays],
  'move to worker': [goes, goes, left, left, left, left, goes, left, left, left, goes, left],
  restart: [goes, goes, goes, left, goes, goes, left, goes, left, goes, goes, goes],
  Temporary: [stays, stays, stays, stays, stays, stays, stays, stays, stays, stays, stays, stays],
  'delete session': [erased, erased, erased, erased, erased, erased, erased, erased, erased, erased, erased, erased],
  'archive and Undo': [stays, stays, stays, stays, stays, stays, stays, stays, stays, stays, stays, stays],
} as const;
type Action = keyof typeof matrix;
const task = { task: { title: 'Ferns', prompt: 'Water plants' }, taskKey: 'todo:1' as const };
const start = createRef<ReturnType<typeof useTaskStart>>();
function Starter() {
  const run = useTaskStart(1);
  useImperativeHandle(start, () => run);
  return null;
}

async function write(id: string) {
  await fill();
  act(() => {
    patchDraftConfig(id, task);
    const note = { filePath: 'a', lineContent: 'a', startLine: 1, endLine: 1 };
    const session = noteSessionKey(id, 'p1');
    const edit = draftItemsOf(id).find((item) => item.kind === 'code')!.id;
    usePendingNotesStore.getState().put(session, { ...note, id: edit, text: 'revision' });
    usePendingNotesStore.getState().put(session, { ...note, id: 'extra', text: 'unfinished' });
    useDraftContent.getState().add(id, [
      { ...note, kind: 'code', note: 'second' },
      { kind: 'capture', type: 'screenshot', imageDataUrl: 'data:image/png;base64,AAAA', note: 'screen' },
    ]);
    useFileReferences.getState().choose(id, { workerId: LOCAL.id, reference: { name: 'source.md', text: 'contents' } });
    const { noteOn } = useDraftContent.getState();
    noteOn(id, { on: 'file', id: client.composer.getState().attachments[0]!.id, name: 'notes.txt' }, 'on the upload');
    noteOn(id, { on: 'reference', id: referenceId(chosenFileFor(id)!), name: 'source.md' }, 'on the file');
  });
}

function present(id: string) {
  const box = client.composer.getState();
  const items = draftItemsOf(id);
  const typed = typedNotesOf(id);
  return [
    box.text === 'compare @Prior',
    items.some((i) => i.kind === 'quote' && i.quote === 'quoted'),
    items.some((item) => item.note === 'second'),
    items.some((item) => item.note === 'screen'),
    typed.some((n) => n.text === 'unfinished'),
    typed.some((n) => n.text === 'revision'),
    box.attachments.some((a) => a.name === 'notes.txt'),
    sessionReferencesFor(id).get('Prior') === '/logs/prior.jsonl',
    chosenFileFor(id)?.reference.name === 'source.md',
    getDraftConfig(id)?.taskKey === task.taskKey,
    items.some((item) => item.note === 'on the upload' && box.attachments.some((file) => file.id === item.id)),
    items.some((item) => item.note === 'on the file'),
  ];
}

async function exercise(action: Action, id: string) {
  switch (action) {
    case 'change project':
    case 'folder disappears': {
      const to = action === 'change project' ? { ...SETUP, projectId: 'p2' } : { ...SETUP, ...task };
      act(() => moveDraft(id, getDraftConfig(id), to, () => setDraftConfig(id, to)));
      return;
    }
    case 'switch back':
      await visit(REMOTE);
      await visit(LOCAL);
      return;
    case 'move to worker':
      return go(REMOTE);
    case 'start task':
      await act(
        async () =>
          void (await start.current!('todo:2', async () => ({ chatId: 'chat-9', initialMessage: 'another task' }))),
      );
      await flush();
      expect(main()).toBe('chat-9');
      expect(client.composer.getState().text).toBe('another task');
      return openSession(id);
    case 'Temporary':
      act(() => patchDraftConfig(id, { temporary: true }));
      expect(() => saveRestartDrafts()).toThrow();
      expect(readAll()).toEqual([]);
      return;
    case 'delete session':
      return act(async () => makeChatsRemoteAdapter(1).delete(id));
    case 'archive and Undo': {
      const pending = archiveAfterUndo(LOCAL.id, id, 'Tests', () => makeChatsRemoteAdapter(1).archive(id));
      await undo();
      return pending;
    }
    case 'restart':
      return;
  }
}

function onRestart() {
  let files: string[] = [];
  act(() => void saveRestartDrafts((names) => (files = names)));
  const [record] = readAll();
  expect(record?.worker).toBe(LOCAL.id);
  const draft = record!.draft!;
  expect(files.sort()).toEqual(['notes.txt', 'screenshot1.png', 'source.md']);
  const has = (note: string) => draft.items.some((i) => i.note === note);
  return [
    draft.text === 'compare @Prior',
    draft.items.some((i) => i.kind === 'quote' && i.quote === 'quoted'),
    has('second'),
    draft.items.some((i) => i.kind === 'capture' && !!i.imageDataUrl),
    has('unfinished'),
    has('revision'),
    draft.attachments.length > 0,
    draft.references.Prior === '/logs/prior.jsonl',
    !!record?.message?.sendMeta?.turnContext?.fileReference,
    record?.setup?.taskKey === task.taskKey,
    has('on the upload'),
    has('on the file'),
  ];
}

it.each(Object.keys(matrix) as Action[])('keeps each part in its place on %s', async (action) => {
  await openDraft(<Starter />);
  if (action === 'delete session' || action === 'archive and Undo') {
    await openSession();
    act(() => setDraftConfig(main(), SETUP));
  }
  if (action === 'folder disappears') act(() => patchDraftConfig(main(), { boundProjectPath: '/old' }));
  await write(main());
  const all = matrix[action].map(() => true);
  expect(present(main())).toEqual(all);
  await exercise(action, main());
  const parts = action === 'restart' ? onRestart() : present(main());
  expect(parts).toEqual(matrix[action].map((status) => status === goes || status === stays));
  if (action !== 'restart' && matrix[action].some((status) => status === left)) {
    const [, options] = toasts.info.mock.lastCall!;
    expect(options.description).toMatch(/1 capture.*3 code notes.*1 session mention.*1 referenced file/);
    await undo();
    expect(present(main())).toEqual(all);
  }
});
