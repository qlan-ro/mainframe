/** Settles records on the daemon's word, for a whole worker: no message box or open chat is needed. */
import { flushBox, emptyBox } from '@/features/sessions/new-thread/unsent-in-chat';
import { queuedMessageStatus } from '@/lib/api/chats';
import { scope, belongs } from './scope';
import { daemonWs } from '@/lib/daemon/ws-client';
import { mfToast } from '@/lib/toast';
import { useCloudAccount } from '@/features/cloud/account';
import { refreshCloud, seatIn } from '@/features/cloud/workspace';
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
  isHere,
  recordsOf,
  useOutbox,
} from './outbox';
import { isLeftInQueue, type OutboxRecord } from './record';

const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 60_000;

const idOf = async (record: OutboxRecord): Promise<string> =>
  record.messageId ?? keyedMessageId(record.chat, record.key);

export function settleBox(r: OutboxRecord, answer: NonNullable<OutboxRecord['answer']> | 'queued') {
  if (!isHere(r)) return;
  if (!r.aside) flushBox(r.chat);
  const latest = getRecord(r.id);
  if (latest?.state !== 'placed' || latest.token) return;
  const sent = answer === 'sent';
  if (latest.changed || (!sent && answer !== 'queued')) {
    change(r.id, ['placed'], () => ({
      maybe: answer === 'uncertain' ? true : undefined,
      pending: undefined,
      answer: undefined,
    }));
    if (sent) mfToast.info('The earlier version was already sent.');
    return;
  }
  if (!r.aside) emptyBox(r.chat);
  if (sent) mfToast.info('This message was already sent', { description: 'It is part of the conversation now.' });
  if (answer === 'queued') foundInQueue(r);
  else accept(r.id);
}

function delivered(r: OutboxRecord, queued = false) {
  if (r.state === 'placed') settleBox(r, queued ? 'queued' : 'sent');
  else if (queued) foundInQueue(r);
  else accept(r.id);
}

/** A send without an answer arrived: it is in the daemon's queue. */
function foundInQueue({ id }: OutboxRecord): void {
  const left = { state: 'sending', written: true, inQueue: true, queued: undefined, stopped: undefined } as const;
  change(id, ['uncertain', 'placed'], () => ({
    ...left,
    returnOnRemoval: undefined,
    reason: undefined,
    remedy: undefined,
  }));
}

/**
 * The daemon showed these messages of `chat`. In its queue one proves only that a send without an answer arrived: a
 * message it gave back can still stand in an older snapshot.
 */
export async function saw(chat: string, ids: ReadonlySet<string>, where: 'transcript' | 'queue'): Promise<void> {
  for (const record of recordsOf(chat)) {
    if (
      record.token ||
      record.state === 'asking' ||
      record.state === 'accepted' ||
      (record.state === 'placed' && !record.maybe)
    )
      continue;
    if (where === 'queue' && record.state !== 'uncertain' && !(record.state === 'placed' && record.maybe)) continue;
    if (!ids.has(await idOf(record)) || getRecord(record.id) !== record) continue;
    delivered(record, where === 'queue');
  }
}

async function ask(port: number, record: OutboxRecord): Promise<void> {
  if (record.state === 'placed' && record.answer) return settleBox(record, record.answer);
  const id = await idOf(record);
  if (!isHere(record) || getRecord(record.id) !== record) return;
  const { state } = await queuedMessageStatus(port, record.chat, id);
  const now = getRecord(record.id);
  if (now !== record || now.token) return;
  if (state === 'delivered' || state === 'queued') delivered(now, state === 'queued');
  else if (state === 'not_found' && isLeftInQueue(now)) {
    change(now.id, ['sending', 'uncertain'], () => ({
      state: 'uncertain',
      maybe: true,
      inQueue: undefined,
      written: undefined,
    }));
  }
}

/** The daemon cannot reach Cloud, so the task of an accepted message is moved from here until Cloud has said it is. A
 *  task nobody has goes to the person who started it. */
async function startCloudTask(record: OutboxRecord): Promise<void> {
  const { id, setup, cloud } = record;
  if (record.answer) return void drop(id);
  const { account } = useCloudAccount.getState();
  const [, project, issue] = setup?.taskKey?.split(':') ?? [];
  if (!account || account.profile.id !== cloud || !project || !issue) return;
  const found = await account.api.issue(project, issue).catch((error: unknown) => {
    if ((error as { status?: number }).status === 404) return undefined;
    throw error;
  });
  if (getRecord(id) !== record || useCloudAccount.getState().account !== account) return;
  const seat = found && !found.assigneeId && found.status !== 'done' ? seatIn(account, project) : undefined;
  const change = {
    ...(found?.status === 'open' && { status: 'in_progress' as const }),
    ...(seat && { assigneeId: seat }),
  };
  const changed = !!found && Object.keys(change).length > 0;
  if (changed) await account.api.updateIssue(project, issue, { revision: found.revision, ...change });
  drop(id);
  if (changed) await refreshCloud();
}

const waits = ({ state, inQueue, maybe, token, answer }: OutboxRecord) =>
  !token && (inQueue || state === 'uncertain' || state === 'accepted' || (state === 'placed' && (maybe || answer)));

/** The daemon moved the task of an accepted message; the list on screen is read again. */
function refreshTasks(port: number, { setup }: OutboxRecord): void {
  if (!setup?.taskKey?.startsWith('todo:') || !setup.projectId) return;
  void useTodosStore.getState().load(port, setup.projectId);
}

function settleDue(due: OutboxRecord[], pending: Set<string>, port: number) {
  return Promise.all(
    due
      .filter((r) => !pending.has(r.id))
      .map((record) => {
        pending.add(record.id);
        return (record.state === 'accepted' ? startCloudTask(record) : ask(port, record))
          .catch((error: unknown) => console.warn('[outbox] could not settle a message yet', { id: record.id, error }))
          .finally(() => pending.delete(record.id));
      }),
  );
}

/** For the active worker, until the returned function is called. */
export function startReconciling(port: number): () => void {
  const place = scope('', port);
  let stopped = false;
  const dueHere = () => useOutbox.getState().records.filter((r) => belongs(r, place) && isHere(r) && waits(r));
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wait = FIRST_WAIT_MS;
  let known = new Set<string>();
  const run = async () => {
    clearTimeout(timer);
    await adoptOrphans();
    if (stopped) return;
    const due = dueHere();
    known = new Set(due.map(({ id }) => id));
    await settleDue(due, pending, port);
    clearTimeout(timer);
    if (stopped || !dueHere().length) return;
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
    onLeft((record, accepted) => accepted && belongs(record, place) && isHere(record) && refreshTasks(port, record)),
    useOutbox.subscribe(() => {
      const due = dueHere();
      if (due.some(({ id }) => !known.has(id))) again();
    }),
  ];
  window.addEventListener('focus', again);
  return () => {
    stopped = true;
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
