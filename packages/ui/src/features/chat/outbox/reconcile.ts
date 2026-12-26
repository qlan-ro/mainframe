/** Settles records on the daemon's word, for a whole worker: no message box or open chat is needed. */
import { queuedMessageStatus } from '@/lib/api/chats';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { daemonWs } from '@/lib/daemon/ws-client';
import { mfToast } from '@/lib/toast';
import { useCloudAccount } from '@/features/cloud/account';
import { refreshCloud } from '@/features/cloud/workspace';
import { useTodosStore } from '@/features/tasks/use-todos-store';
import { keyedMessageId } from '../controller/keyed-message-id';
import {
  accept,
  adoptOrphans,
  change,
  drop,
  getRecord,
  onLeft,
  openOutbox,
  recordsHere,
  recordsOf,
  useOutbox,
} from './outbox';
import { isLeftInQueue, type OutboxRecord } from './record';

const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 60_000;

const idOf = async (record: OutboxRecord): Promise<string> =>
  record.messageId ?? keyedMessageId(record.chat, record.key);

/** A send without an answer arrived: it is in the daemon's queue. */
function foundInQueue({ id, draft, bubble }: OutboxRecord): void {
  if (!draft || bubble) return accept(id);
  const left = { state: 'sending', written: true, by: '', queued: undefined, stopped: undefined } as const;
  change(id, ['uncertain'], () => ({ ...left, reason: undefined, remedy: undefined }));
}

/**
 * The daemon showed these messages of `chat`. In its queue one proves only that a send without an answer arrived: a
 * message it gave back can still stand in an older snapshot.
 */
export async function saw(chat: string, ids: ReadonlySet<string>, where: 'transcript' | 'queue'): Promise<void> {
  for (const record of recordsOf(chat)) {
    if (record.state === 'placed' || record.state === 'accepted') continue;
    if (where === 'queue' && record.state !== 'uncertain') continue;
    if (!ids.has(await idOf(record)) || getRecord(record.id)?.key !== record.key) continue;
    if (where === 'queue') foundInQueue(record);
    else accept(record.id);
  }
}

async function ask(port: number, record: OutboxRecord): Promise<void> {
  const { state } = await queuedMessageStatus(port, record.chat, await idOf(record));
  const now = getRecord(record.id);
  if (!now || now.key !== record.key || (now.state !== 'uncertain' && !isLeftInQueue(now))) return;
  if (state === 'delivered') accept(now.id);
  else if (state === 'queued') foundInQueue(now);
  // It was in the queue, so it is not on its way: another device removed it.
  else if (state === 'not_found' && isLeftInQueue(now)) drop(now.id);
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
    const due = recordsHere().filter((record) => waits(record) || isLeftInQueue(record));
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
  void outboxOpened().then(again);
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
/** Once what was stored at the start is read. */
export function outboxOpened(): Promise<void> {
  return (opened ??= openOutbox().then((old) => {
    if (old > 0)
      mfToast.info(old === 1 ? 'An unsent message was removed' : `${old} unsent messages were removed`, {
        description: 'They were older than 90 days.',
      });
  }));
}
