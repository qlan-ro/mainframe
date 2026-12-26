import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useOpenComposer } from '../composer/unsent/open-composers';
import { WINDOW_ID } from '../composer/queue/held-row';
import { useHeldQueue } from '../composer/queue/held-queue-store';
import { parkDraft, takeStash } from './draft-stash';
import { saveRestartDrafts } from './restart-drafts';

const local = getActiveDaemon();
const other = { ...local, id: 'another' };
function worker(temporary = false) {
  const item = { id: 'same', custom: { temporary } } as SessionItem;
  return { online: true, items: [item], projects: [], bots: {}, unread: [] };
}
const open = (text: string) =>
  renderHook(() =>
    useOpenComposer(
      'same',
      () => ({ text, attachments: [] }),
      () => {},
    ),
  );
afterEach(() => {
  vi.restoreAllMocks();
  setActiveDaemon(local);
  useWorkerSessions.setState({ workers: {} });
  useHeldQueue.setState({ byChat: {} });
  takeStash('same');
});

it('saves a parked file and a mounted draft for their own workers', async () => {
  useWorkerSessions.setState({ workers: { local: worker(), another: worker() } });
  parkDraft('same', { text: 'local text', attachments: [new File(['abc'], 'note.txt', { type: 'text/plain' })] });
  setActiveDaemon(other);
  open('other text');
  await saveRestartDrafts();
  const stored = JSON.parse(localStorage.getItem('mf:held-queue')!).state.byChat.same;
  expect(stored).toMatchObject([
    { daemon: 'local', content: 'local text', back: { state: 'field', files: [{ name: 'note.txt', data: 'YWJj' }] } },
    { daemon: 'another', content: 'other text', back: { state: 'field', files: [] } },
  ]);
  window.dispatchEvent(new Event('pagehide'));
  const taken = () => useHeldQueue.getState().takeForField('same', new Set(), new Set());
  expect(taken().map((row) => row.content)).toEqual(['other text']);
  setActiveDaemon(local);
  expect(taken().map((row) => row.content)).toEqual(['local text']);
});

it('saves again after a crash, beside what the closed window left and in place of its own earlier copy', async () => {
  useWorkerSessions.setState({ workers: { local: worker() } });
  const queue = useHeldQueue.getState();
  const old = { messageId: 'old', timestamp: '2025-01-01', content: 'from the closed window' };
  queue.hold('same', old, { back: { state: 'field', by: 'closed', files: [] } });
  queue.hold(
    'same',
    { ...old, messageId: 'mine', content: 'before editing' },
    { back: { state: 'field', by: WINDOW_ID } },
  );
  open('after editing');
  const undo = await saveRestartDrafts();
  const contents = () => useHeldQueue.getState().byChat.same?.map((row) => row.content);
  expect(contents()).toEqual(['from the closed window', 'after editing']);
  undo();
  expect(contents()).toEqual(['from the closed window', 'before editing']);
});

it('waits for a message this window is still taking out of the queue', async () => {
  useWorkerSessions.setState({ workers: { local: worker() } });
  const queue = useHeldQueue.getState();
  queue.hold('same', { messageId: 'm', timestamp: '2025-01-01', content: 'x' }, { back: { state: 'asking' } });
  queue.takeForField('same', new Set(), new Set());
  open('typed');
  await expect(saveRestartDrafts()).rejects.toThrow('Already returning');
});

it('ignores a send that a closed window never finished', async () => {
  const claim = { by: 'closed', press: 'p', at: Date.now() - 60_000 };
  useHeldQueue.setState({ byChat: { same: [{ messageId: 'm', timestamp: '2025-01-01', content: 'x', claim }] } });
  await expect(saveRestartDrafts()).resolves.toBeTypeOf('function');
});

it.each(['temporary', 'unknown', 'full disk'])('blocks restart and leaves the field alone for %s', async (reason) => {
  useWorkerSessions.setState({ workers: reason === 'unknown' ? {} : { local: worker(reason === 'temporary') } });
  open('private');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  if (reason === 'full disk')
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
  await expect(saveRestartDrafts()).rejects.toThrow();
  expect(localStorage.getItem('mf:held-queue') ?? '').not.toContain('private');
  expect(takeStash('same')).toBeUndefined();
});

it('keeps restored fields out of Send now and removes the restart copy if the daemon refuses', async () => {
  useWorkerSessions.setState({ workers: { local: worker() } });
  open('unsent');
  const queue = useHeldQueue.getState();
  queue.hold('same', { messageId: 'old', timestamp: '2025-01-01', content: 'held' });
  const undo = await saveRestartDrafts();
  expect(queue.claimOne('same', 'old', 'press').map((row) => row.content)).toEqual(['held']);
  undo();
  expect(useHeldQueue.getState().byChat.same?.map((row) => row.content)).toEqual(['held']);
});
