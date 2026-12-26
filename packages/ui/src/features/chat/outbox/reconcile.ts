/** Settles records on the daemon's word, for a whole worker: no message box or open chat is needed. */
import { queuedMessageStatus } from '@/lib/api/chats';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { daemonWs } from '@/lib/daemon/ws-client';
import { mfToast } from '@/lib/toast';
import { useCloudAccount } from '@/features/cloud/account';
import { refreshCloud } from '@/features/cloud/workspace';
import { useTodosStore } from '@/features/tasks/use-todos-store';
import { keyedMessageId } from '../controller/keyed-message-id';
import { accept, adoptOrphans, drop, getRecord, onLeft, openOutbox, recordsHere, recordsOf, useOutbox } from './outbox';
import type { OutboxRecord } from './record';

const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 60_000;

const idOf = async (record: OutboxRecord): Promise<string> =>
  record.messageId ?? keyedMessageId(record.chat, record.key);

/**
 * The daemon showed these messages of `chat`. In its queue one proves only that a send without an answer arrived: a
 * message it gave back can still stand in an older snapshot.
 */
export async function saw(chat: string, ids: ReadonlySet<string>, where: 'transcript' | 'queue'): Promise<void> {
  for (const record of recordsOf(chat)) {
    if (record.state === 'placed' || record.state === 'accepted') continue;
    if (where === 'queue' && record.state !== 'uncertain') continue;
    if (ids.has(await idOf(record)) && getRecord(record.id)?.key === record.key) accept(record.id);
  }
}

async function ask(port: number, record: OutboxRecord): Promise<void> {
  const { state } = await queuedMessageStatus(port, record.chat, await idOf(record));
  if (state !== 'delivered' && state !== 'queued') return;
  if (getRecord(record.id)?.state === 'uncertain') accept(record.id);
}

/** The daemon cannot reach Cloud, so the task of an accepted message is moved from here until Cloud has said it is. */
async function startCloudTask({ id, setup }: OutboxRecord): Promise<void> {
  const { account } = useCloudAccount.getState();
  const [, project, issue] = setup?.taskKey?.split(':') ?? [];
  if (!account || !project || !issue) return;
  const found = await account.api.issue(project, issue).catch((error: unknown) => {
    if ((error as { status?: number }).status === 404) return undefined;
    throw error;
  });
  const open = found?.status === 'open';
  if (open) await account.api.updateIssue(project, issue, { revision: found.revision, status: 'in_progress' });
  drop(id);
  if (open) await refreshCloud();
}

const waits = ({ state }: OutboxRecord) => state === 'uncertain' || state === 'accepted';

/** The daemon moved the task of an accepted message; the list on screen is read again. */
function refreshTasks(port: number, { setup }: OutboxRecord): void {
  if (!setup?.taskKey?.startsWith('todo:') || !setup.projectId) return;
  void useTodosStore.getState().load(port, setup.projectId);
}

/** For the active worker, until the returned function is called. */
export function startReconciling(port: number): () => void {
  const worker = getActiveDaemon().id;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wait = FIRST_WAIT_MS;
  let known = '';
  const run = async () => {
    clearTimeout(timer);
    await adoptOrphans();
    if (getActiveDaemon().id !== worker) return;
    const due = recordsHere().filter(waits);
    known = due.map(({ id }) => id).join();
    await Promise.all(
      due.map((record) =>
        (record.state === 'accepted' ? startCloudTask(record) : ask(port, record)).catch((error: unknown) =>
          console.warn('[outbox] could not settle a message yet', { id: record.id, error }),
        ),
      ),
    );
    clearTimeout(timer);
    if (!recordsHere().some(waits)) return;
    timer = setTimeout(() => void run(), wait);
    wait = Math.min(wait * 2, LONGEST_WAIT_MS);
  };
  const again = () => {
    wait = FIRST_WAIT_MS;
    void run();
  };
  void openOnce().then(again);
  const stops = [
    daemonWs.subscribeConnection(again),
    onLeft((record, accepted) => accepted && refreshTasks(port, record)),
    useOutbox.subscribe(() => {
      const due = recordsHere().filter(waits);
      if (due.some(({ id }) => !known.includes(id))) again();
    }),
  ];
  window.addEventListener('focus', again);
  return () => {
    clearTimeout(timer);
    window.removeEventListener('focus', again);
    for (const stop of stops) stop();
  };
}

let opened: Promise<void> | undefined;
function openOnce(): Promise<void> {
  return (opened ??= openOutbox().then((old) => {
    if (old > 0)
      mfToast.info(old === 1 ? 'An unsent message was removed' : `${old} unsent messages were removed`, {
        description: 'They were older than 90 days.',
      });
  }));
}
