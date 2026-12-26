import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useOpenComposer } from '../composer/unsent/open-composers';
import { useHeldQueue } from '../composer/queue/held-queue-store';
import { parkDraft, takeStash } from './draft-stash';
import { saveRestartDrafts } from './restart-drafts';

const local = getActiveDaemon();
const other = { ...local, id: 'another' };
function worker(temporary = false) {
  const item = { id: 'same', custom: { temporary } } as SessionItem;
  return { online: true, items: [item], projects: [], bots: {}, unread: [] };
}
afterEach(() => {
  vi.restoreAllMocks();
  setActiveDaemon(local);
  useWorkerSessions.setState({ workers: {} });
  useHeldQueue.setState({ byChat: {} });
  takeStash('same');
});

it('restores a parked file and a mounted draft to their own workers after reload', async () => {
  useWorkerSessions.setState({ workers: { local: worker(), another: worker() } });
  const file = new File(['abc'], 'note.txt', { type: 'text/plain' });
  parkDraft('same', { text: 'local text', attachments: [file] });
  setActiveDaemon(other);
  renderHook(() =>
    useOpenComposer(
      'same',
      () => ({ text: 'other text', attachments: [] }),
      () => {},
    ),
  );
  await saveRestartDrafts();
  const saved = localStorage.getItem('mf:held-queue')!;
  setActiveDaemon(local);
  takeStash('same');
  localStorage.setItem('mf:held-queue', saved);
  await useHeldQueue.persist.rehydrate();
  setActiveDaemon(other);
  expect(takeStash('same')?.text).toBe('other text');
  expect(takeStash('same')).toBeUndefined();
  expect(localStorage.getItem('mf:held-queue')).toContain('other text');
  useHeldQueue.getState().forgetField('same');
  expect(localStorage.getItem('mf:held-queue')).not.toContain('other text');
  setActiveDaemon(local);
  const draft = takeStash('same');
  expect(draft?.text).toBe('local text');
  expect(draft?.attachments[0]?.name).toBe('note.txt');
  const reader = new FileReader();
  const read = new Promise((resolve) => {
    reader.onload = () => resolve(reader.result);
  });
  reader.readAsText(draft!.attachments[0]!);
  expect(await read).toBe('abc');
});

it.each(['temporary', 'unknown', 'full disk'])('blocks restart and leaves the field alone for %s', async (reason) => {
  useWorkerSessions.setState({ workers: reason === 'unknown' ? {} : { local: worker(reason === 'temporary') } });
  renderHook(() =>
    useOpenComposer(
      'same',
      () => ({ text: 'private', attachments: [] }),
      () => {},
    ),
  );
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
  renderHook(() =>
    useOpenComposer(
      'same',
      () => ({ text: 'unsent', attachments: [] }),
      () => {},
    ),
  );
  const queue = useHeldQueue.getState();
  queue.hold('same', { messageId: 'old', timestamp: '2025-01-01', content: 'held' });
  const undo = await saveRestartDrafts();
  expect(queue.claimOne('same', 'old', 'press').map((row) => row.content)).toEqual(['held']);
  undo();
  expect(takeStash('same')).toBeUndefined();
  expect(useHeldQueue.getState().byChat.same?.map((row) => row.content)).toEqual(['held']);
});
