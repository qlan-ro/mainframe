/**
 * Finishes a move from its record alone, after the live transfer or after a restart. Every step can be
 * repeated. The source says whether the chat moved: then it opens on the destination, else its copy goes.
 */
import { subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { releaseMove } from '../chat/outbox/move-records';
import { forgetTyped } from '../chat/outbox/keep-box';
import { outboxOpened } from '../chat/outbox/reconcile';
import type { ParkedAt } from '../chat/runtime/draft-stash';
import { useCloudAccount } from '../cloud/account';
import { workerLabel } from '../projects/placement/worker-client';
import { rememberWorkspace } from '../project-workers/known-workspaces';
import { isWorkspace } from '../project-workers/workspace-access';
import { confirmWorkerBinding } from '../sessions/run-on/worker-bindings';
import { fetcher, projectWorker, type MoveDestination } from './destinations';
import { fixedWorker, type FixedWorker } from './fixed-worker';
import type { EarlierChoice, Suggestion } from './hand-off-request';
import { rememberHandOffWorker } from './last-worker';
import { askSource, isRefusal, receiptOf, type Verdict } from './move-flow';
import { acceptMoveRequest } from './move-requests';
import { moveUnsent } from './move-unsent';
import { clearMove, moveOf, updateMove } from './moves';
import { activateReviewed, ChangedCheckout } from './open-continuation';
import { moveRecords, type MoveRecord } from './recovery';
import { describeProblem, type Problem } from './review-rules';
import { rememberMove } from './status';
import { resolveWorker, workerLink } from './worker-identity';

const PROBE_MS = 10_000;

export interface Arrival {
  moveId: string;
  /** The original. */
  from: ParkedAt;
  to: MoveDestination;
  chatId: string;
  title?: string;
  /** Why the agent didn't get its first message there. */
  nextStep?: string;
}

const arrivals = new Set<(arrival: Arrival) => void>();
export function onArrival(listener: (arrival: Arrival) => void) {
  arrivals.add(listener);
  return () => void arrivals.delete(listener);
}

const continued = new Map<string, { from: ParkedAt; to: ParkedAt; owner?: string }>();
/** Text typed for an original waits in its message box until the person leaves that worker, which parks it. */
subscribeActiveDaemon(() => {
  for (const { from, to, owner } of continued.values())
    void moveUnsent(from, to, undefined, owner).catch((error: unknown) =>
      console.warn('[session-moves] could not carry the draft', error),
    );
});

export const originalWorker = ({ sourceId }: Pick<MoveRecord, 'sourceId'>) =>
  fixedWorker({ id: sourceId, label: workerLabel(sourceId) });

/** The worker a record names, found again: a project worker by its grant, any other by its own ID. */
async function destinationOf({ workerId, cloudProjectId }: MoveRecord, known?: MoveDestination) {
  if (known) return known;
  if (!isWorkspace(workerId)) return resolveWorker(workerId, (label) => fetcher(label, PROBE_MS));
  const { account } = useCloudAccount.getState();
  if (!account || !cloudProjectId) throw new Error('Sign in to Mainframe Cloud to reach this project’s worker.');
  return projectWorker(workerId, account, cloudProjectId);
}

async function onDestination<T>(
  record: MoveRecord,
  known: MoveDestination | undefined,
  work: (there: FixedWorker, dest: MoveDestination) => Promise<T>,
): Promise<T> {
  const dest = await destinationOf(record, known);
  const there = fixedWorker(dest);
  try {
    if (!isWorkspace(dest.id) && (await workerLink(there.moves, dest.label)) !== record.workerId)
      throw new Error('The destination worker changed. Check its pairing.');
    return await work(there, dest);
  } finally {
    there.close();
  }
}

/** What a committed move leaves on this device. Never before the commit, and harmless when repeated. */
async function remember(record: MoveRecord, known?: MoveDestination) {
  const { sourceId, chatId, moveId, localId, deviceId, projectId, workerId, fingerprint, requestId } = record;
  rememberMove(chatId, { moveId, workerId, projectId, fingerprint }, sourceId);
  if (known?.grant) rememberWorkspace(known.grant.worker);
  if (deviceId) {
    rememberHandOffWorker(deviceId);
    if (localId)
      confirmWorkerBinding({ originWorkerId: sourceId, originProjectId: localId, workerId: deviceId }, projectId);
  }
  if (requestId)
    await acceptMoveRequest(chatId, requestId, moveId, originalWorker(record).moves).catch(() => undefined);
}

/** Opens the chat on the destination and tells the original's worker, which then lists only that one. */
async function arrive(record: MoveRecord, known?: MoveDestination) {
  const { sourceId, chatId, moveId, fingerprint } = record;
  if (moveOf(sourceId, chatId)?.state.kind !== 'arriving') updateMove(record, { kind: 'arriving', waiting: false });
  await remember(record, known);
  await onDestination(record, known, async (there, dest) => {
    const chat = await activateReviewed(there, record);
    await originalWorker(record)
      .moves.arrived(chatId, { moveId, fingerprint, chatId: chat.id })
      .catch((error: unknown) => {
        if (!isRefusal(error)) throw error;
        console.warn('[session-moves] the original stays listed', error);
      });
    const from = { workerId: sourceId, chatId };
    const to = { workerId: dest.id, chatId: chat.id };
    continued.set(moveId, { from, to, owner: record.owner });
    // At the start of the app the stored messages may not be read yet.
    await outboxOpened();
    await moveUnsent(from, to, moveId, record.owner);
    moveRecords.drop(moveId);
    clearMove(moveId);
    const nextStep = chat.nextStep?.status === 'failed' ? chat.nextStep.error : undefined;
    for (const tell of arrivals) tell({ moveId, from, to: dest, chatId: chat.id, title: chat.title, nextStep });
  });
}

async function discardCopy(record: MoveRecord, known?: MoveDestination) {
  await onDestination(record, known, ({ moves }) => moves.discard(record.projectId, receiptOf(record)));
  moveRecords.drop(record.moveId);
}

/** What the person chose for the move, to start it again. */
export const choiceOf = ({ deviceId, projectId, adapterId, leftOut }: MoveRecord): EarlierChoice => ({
  workerId: deviceId,
  projectId,
  adapterId,
  leftOut,
});

export const failMove = (record: MoveRecord, problem: Problem, suggestion?: Suggestion) =>
  updateMove(record, { kind: 'failed', problem, again: { ...choiceOf(record), suggestion } });

const CUT_SHORT: Problem = { title: 'The connection dropped before the session moved.', detail: '' };

/** A source that refuses to answer for a move it was never asked to commit can't commit it any more either. */
async function verdictOn(record: MoveRecord): Promise<Verdict> {
  try {
    return await askSource(originalWorker(record).moves, record);
  } catch (error) {
    if (record.phase === 'staging' && isRefusal(error)) return { kind: 'cancelled' };
    throw error;
  }
}

/** The record after the source had its say. */
async function decided(record: MoveRecord): Promise<MoveRecord> {
  if (record.phase === 'committed' || record.phase === 'cancelled') return record;
  const verdict = await verdictOn(record);
  const next: MoveRecord =
    verdict.kind === 'committed' ? { ...record, phase: 'committed' } : { ...record, phase: 'cancelled' };
  moveRecords.save(next);
  if (verdict.kind !== 'committed') releaseMove(record.moveId);
  if (verdict.kind === 'cancelled') forgetTyped(record.typedId);
  if (verdict.kind === 'cancelled' && record.phase === 'committing') failMove(record, CUT_SHORT);
  if (verdict.kind === 'elsewhere') {
    clearMove(record.moveId);
    rememberMove(record.chatId, verdict.link, record.sourceId);
  }
  return next;
}

/** Rejects while a worker doesn't answer, and then has to be tried again. */
export async function settleMove(record: MoveRecord, known?: MoveDestination): Promise<void> {
  const settled = await decided(record);
  if (settled.phase === 'committed') await arrive(settled, known);
  else await discardCopy(settled, known);
}

/** `error` stopped `record` for good, or until the other worker answers. True when trying again won't help. */
export function explainStop(record: MoveRecord, error: unknown): boolean {
  const lasting = isRefusal(error) || error instanceof ChangedCheckout;
  const now = moveRecords.all().find(({ moveId }) => moveId === record.moveId);
  if (now?.phase === 'committed')
    updateMove(
      record,
      lasting ? { kind: 'held', problem: describeProblem(error) } : { kind: 'arriving', waiting: true },
    );
  else if (lasting && now?.phase === 'committing') {
    releaseMove(record.moveId);
    failMove(record, describeProblem(error));
    forgetTyped(record.typedId);
    moveRecords.drop(record.moveId);
  }
  return lasting;
}
