/** Everything written and not sent when "Restart to update" is pressed: untouched if the restart is refused, back once after it. */
import {
  chatList,
  client,
  codeNote,
  flush,
  LOCAL,
  main,
  mount,
  openDraft,
  openSession,
  REMOTE,
  SETUP,
  visit,
} from './draft-switch-fixture';
import { act, cleanup, screen } from '@testing-library/react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import type { Chat, DaemonTarget } from '@qlan-ro/mainframe-types';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { TooltipProvider } from '@/components/ui/tooltip';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { QueuedRows } from '@/features/chat/composer/queue/QueuedRows';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { add, onDisk, restartOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { useOutbox } from '@/features/chat/outbox/outbox';
import { parkDraft } from '@/features/chat/runtime/draft-stash';
import { saveRestartDrafts } from '@/features/chat/runtime/restart-drafts';
import { noteSessionKey, usePendingNotesStore } from '@/features/editor/inline-comments/pending-notes-store';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { chatControllerRegistry } from '../../runtime/chat-controller-registry';
import {
  getDraftConfig,
  patchDraftConfig,
  setDraftConfig,
  useDraftConfigStore,
  type DraftCfg,
} from '../../runtime/draft-config';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { beginNewThreadSwitch } from '../new-thread-switch-pending';
import { useWorkerSessions } from '../../runtime/worker-sessions';
import type { SessionItem } from '../../view-model/chat-to-thread-custom';

vi.mock('@/lib/daemon/acp-session-config', () => ({ applySetupConfig: vi.fn() }));

const WHOLE_SETUP = {
  ...{ ...SETUP, permissionMode: 'default', planMode: false, effort: null },
  ...{ fast: false, ultracode: false, adaptiveThinking: false },
} as DraftCfg;
const BOX = (
  <TooltipProvider>
    <QueuedRows />
  </TooltipProvider>
);
const records = () => useOutbox.getState().records;
const type = (text: string) => act(async () => client.composer.setText(text));
const openNew = async () => {
  await act(async () => void (await client.threads.switchToNewThread()));
  await flush();
};
function save() {
  let undo = () => {};
  act(() => void (undo = saveRestartDrafts()));
  return () => act(undo);
}
const list = (id: string, ...workers: DaemonTarget[]) => {
  const item = { id, custom: { temporary: false } } as SessionItem;
  const sessions = { online: true, items: [item], projects: [], bots: {}, unread: [] };
  useWorkerSessions.setState({ workers: Object.fromEntries(workers.map(({ id }) => [id, sessions])) });
};
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));

const TYPED = { id: 'typed', filePath: 'b', startLine: 3, endLine: 3, lineContent: 'b', text: 'not added yet' };
/** One of everything a message can hold. */
async function write(text: string) {
  act(() => {
    useComposerSegments.getState().append(main(), { quote: 'quoted', liveText: '' });
    useDraftContent.getState().add(main(), [codeNote('a comment')]);
    usePendingNotesStore.getState().put(noteSessionKey(main(), 'p1'), TYPED);
  });
  await act(async () => client.composer.addAttachment(new File(['abc'], 'notes.txt', { type: 'text/plain' })));
  await type(text);
}
const box = () => ({
  text: client.composer.getState().text,
  files: client.composer.getState().attachments.map(({ name }) => name),
  quote: useComposerSegments.getState().byThread[main()]?.liveQuote?.text,
  comments: draftItemsOf(main()).map(({ note }) => note),
});
const EMPTY = { text: '', files: [], comments: [] };
const back = (text: string) => ({ text, files: [], quote: 'quoted', comments: ['not added yet', 'a comment'] });

/** The app starts again with only its disk. `late`: a session is open before the disk is read. */
async function relaunch({ target = LOCAL, late = false } = {}) {
  const disk = Array.from(localStorage, (_, i) => localStorage.key(i)!).map((key) => [key, localStorage.getItem(key)!]);
  cleanup();
  chatControllerRegistry.disposeAll();
  forgetWorkers(() => true);
  useDraftContent.setState({ byThread: {} });
  useComposerSegments.setState({ byThread: {} });
  usePendingNotesStore.setState({ bySession: {} });
  useDraftConfigStore.setState({ drafts: new Map() });
  useNewThreadReady.setState({ readyIds: new Set(), initializations: new Map() });
  for (const [key, value] of disk) localStorage.setItem(key!, value!);
  setActiveDaemon(target);
  if (!late) await restartOutbox();
  mount(BOX);
  await flush();
  if (late) await act(async () => void (await restartOutbox()));
}

beforeEach(() => {
  usePendingNotesStore.setState({ bySession: {} });
  useWorkerSessions.setState({ workers: {} });
});

it('leaves every message box as it was when the restart is refused, and nothing for later', async () => {
  await openDraft(BOX);
  await write('a new session');
  await openSession();
  await write('to the session');
  const before = box();
  const refuse = save();
  await settle();
  expect(onDisk()).toContain('a new session');
  await refuse();
  await settle();
  expect(box()).toEqual(before);
  expect(records()).toEqual([]);
  expect(onDisk()).not.toMatch(/a new session|to the session|not added yet/);
  await openSession(client.threads.getState().newThreadId);
  expect(box()).toMatchObject({ text: 'a new session', comments: ['a comment'], files: ['notes.txt'] });
});

it('brings each message back once, with its quotes, comments and the names of its files', async () => {
  chatList.mockResolvedValue([{ id: 'chat-9', projectId: 'p9' } as Chat, { id: 'chat-8', projectId: 'p9' } as Chat]);
  await openDraft(BOX);
  await write('a new session');
  await openSession('chat-8');
  await write('to a session behind');
  await openSession();
  await write('to the open session');
  save();
  await relaunch();

  await openSession();
  await settle();
  expect(box()).toEqual(back('to the open session'));
  expect(screen.getByTestId('composer-unsent-reason')).toHaveTextContent('notes.txt');
  await openSession('chat-8');
  await settle();
  expect(box()).toEqual(back('to a session behind'));
  await openSession();
  await settle();
  expect(box()).toEqual(back('to the open session'));
  await openNew();
  await settle();
  expect(box()).toEqual(back('a new session'));
  // It is in the project it was written for, not in whichever one is picked next.
  expect(getDraftConfig(main())).toMatchObject(SETUP);
});

it('brings a new session back into the one the app starts on', async () => {
  chatList.mockResolvedValue([]);
  await openDraft(BOX);
  await write('a new session');
  save();
  await relaunch();
  await settle();
  expect(box()).toEqual(back('a new session'));
});

it('keeps a new session that only has a task', async () => {
  await openDraft(BOX);
  const task = { taskKey: 'todo:1' as const, task: { title: 'Ferns', prompt: 'Work on the ferns' } };
  act(() => patchDraftConfig(main(), task));
  save();
  await relaunch();
  await openNew();
  await settle();
  expect(getDraftConfig(main())).toMatchObject(task);
  expect(box()).toMatchObject(EMPTY);
});

it('does not put the comments of one project into a new session of another', async () => {
  await openDraft(BOX);
  await write('a new session');
  save();
  await relaunch({ late: true });
  // "+" on the other project, as `openNewThreadDraft` does it.
  const { release } = beginNewThreadSwitch('p2');
  await openNew();
  const [ready, slot] = [useNewThreadReady.getState(), main()];
  const attempt = ready.beginInitialization(slot, async () => SETUP, 'p2');
  act(release);
  await settle();
  act(() => {
    setDraftConfig(slot, { ...SETUP, projectId: 'p2' });
    ready.completeInitialization(slot, attempt);
  });
  await settle();
  expect(box()).toMatchObject({ text: 'a new session', quote: 'quoted', comments: [] });
  expect(getDraftConfig(slot)).toMatchObject({ projectId: 'p2' });
});

it('keeps what is written on another worker, in a session and in a new one, for that worker', async () => {
  await openDraft(BOX);
  await write('a new session here');
  await openSession();
  await write('to the session here');
  await visit(REMOTE);
  await openSession();
  await type('to the session there');
  list('chat-9', LOCAL, REMOTE);
  save();
  await relaunch({ target: REMOTE });

  await openSession();
  await settle();
  expect(box()).toMatchObject({ ...EMPTY, text: 'to the session there' });
  await openNew();
  await settle();
  expect(box()).toMatchObject(EMPTY);
  await visit(LOCAL);
  await openSession();
  await settle();
  expect(box()).toMatchObject({ text: 'to the session here', quote: 'quoted', comments: ['a comment'] });
  await openNew();
  await settle();
  expect(box()).toMatchObject({ text: 'a new session here', quote: 'quoted', comments: ['a comment'] });
});

it('returns a message to the session it was written in when that one was created and released since the launch', async () => {
  const draft = await openDraft(BOX);
  act(() => setDraftConfig(draft, WHOLE_SETUP));
  vi.mocked(createAcpSession).mockResolvedValue({ id: 'chat-5' } as Chat);
  await act(async () => void (await client.threads.item({ id: draft }).initialize()));
  await openSession();
  act(() => client.threads.item({ id: draft }).detach());
  act(() => chatControllerRegistry.dispose('chat-5'));
  parkDraft(draft, { text: 'a follow-up', attachments: [] });
  list('chat-5', LOCAL);
  save();
  expect(records()).toMatchObject([{ chat: 'chat-5', draft: { text: 'a follow-up' } }]);
});

it('has one copy after a restart that was accepted but did not happen, and a second try', async () => {
  await openDraft(BOX);
  await openSession();
  await write('first');
  save();
  await type('second');
  save();
  await relaunch();
  await openSession();
  await settle();
  expect(box()).toEqual(back('second'));
});

it('keeps an edited message in its box, and the key it was sent under, through a refused restart', async () => {
  await openDraft(BOX);
  await openSession();
  act(
    () => void add({ chat: 'chat-9', state: 'returned', temporary: false, key: 'k', message: { text: 'taken back' } }),
  );
  await settle();
  expect(box()).toMatchObject({ ...EMPTY, text: 'taken back' });
  await save()();
  await settle();
  expect(box()).toMatchObject({ ...EMPTY, text: 'taken back' });
  expect(records()).toMatchObject([{ state: 'placed', key: 'k', draft: { text: 'taken back' } }]);
});

it.each<[string, () => void]>([
  ['the message is for a temporary session', () => setDraftConfig(main(), { ...SETUP, temporary: true })],
  [
    'the disk is full',
    () => {
      const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new Error('full');
      });
      onTestFinished(() => full.mockRestore());
    },
  ],
  ['a message is on its way', () => void add({ chat: 'chat-9', temporary: false, message: { text: 'sent now' } })],
  [
    'an unsent message is in memory only',
    () => void add({ chat: 'chat-9', state: 'failed', temporary: true, message: { text: 'x' } }),
  ],
])('stops the restart, and leaves the box alone, when %s', async (_why, arrange) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await openDraft(BOX);
  await write('private');
  act(arrange);
  const before = { box: box(), records: records() };
  expect(() => saveRestartDrafts()).toThrow();
  expect({ box: box(), records: records() }).toEqual(before);
  expect(onDisk()).not.toContain('private');
});
