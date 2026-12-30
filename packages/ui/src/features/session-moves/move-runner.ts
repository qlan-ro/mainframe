/**
 * Carries moves out while the app is open, whatever is on screen and whichever worker is active. A record is
 * saved before the first byte leaves, so a restart settles what was cut short. It never goes on after quitting.
 */
import { forgetTyped } from '../chat/outbox/keep-box';
import { holdMove, MessageBusy, releaseMove } from '../chat/outbox/move-records';
import { cloudId } from '../chat/outbox/scope';
import { mfToast } from '@/lib/toast';
import type { projectAccess } from '../cloud/workspace';
import { reloadRemoteDaemons } from '../daemon/use-daemon-registry';
import { isWorkspace } from '../project-workers/workspace-access';
import { workerLabel } from '../projects/placement/worker-client';
import { keepUnsent } from '../sessions/new-thread/unsent-in-chat';
import type { MoveDestination } from './destinations';
import { fixedWorker } from './fixed-worker';
import type { Suggestion } from './hand-off-request';
import { makeWay } from './make-way';
import { runMove, type MoveOutcome, type MovePlan } from './move-flow';
import { clearMove, isUnderWay, moveOf, showMove, updateMove, type MoveState } from './moves';
import { moveRecords, type MoveRecord } from './recovery';
import { describeProblem, type Problem } from './review-rules';
import { choiceOf, explainStop, failMove, originalWorker, settleMove } from './settle-move';
import { knownLabel } from './worker-identity';

export interface MoveJob {
  plan: MovePlan;
  to: MoveDestination;
  /** The chat's project on the original's worker. */
  localId: string;
  /** Where the chat's project is shared, which decides about an open offer of it. */
  shared?: ReturnType<typeof projectAccess>;
  /** The open offer the owner was told this ends. */
  withdraws?: string;
  suggestion?: Suggestion;
}

const WAITS_MS = [5_000, 10_000, 30_000];
/** Before the commit, by move. */
const cancellable = new Map<string, AbortController>();
const working = new Set<string>();
/** A worker refused to go on. The person or the next start of the app tries again. */
const resting = new Set<string>();
const destinations = new Map<string, MoveDestination>();
let timer: ReturnType<typeof setTimeout> | undefined;
let tries = 0;

const waiting = () => moveRecords.all().filter(({ moveId }) => !working.has(moveId) && !resting.has(moveId));

function tryLater() {
  clearTimeout(timer);
  if (!waiting().length) return void (tries = 0);
  timer = setTimeout(() => void settleWaiting(), WAITS_MS[Math.min(tries++, WAITS_MS.length - 1)]);
}

async function attempt(record: MoveRecord) {
  working.add(record.moveId);
  try {
    await settleMove(record, destinations.get(record.moveId));
    destinations.delete(record.moveId);
  } catch (error) {
    if (explainStop(record, error)) resting.add(record.moveId);
  } finally {
    working.delete(record.moveId);
  }
}

async function settleWaiting() {
  await Promise.all(waiting().map(attempt));
  tryLater();
}

const recordOf = ({ plan, to, localId, shared, suggestion }: MoveJob): MoveRecord => ({
  moveId: crypto.randomUUID(),
  workerId: plan.workerId,
  projectId: plan.projectId,
  fingerprint: plan.check.fingerprint,
  sourceId: plan.sourceId,
  owner: cloudId(),
  chatId: plan.chatId,
  phase: 'staging',
  localId,
  deviceId: to.id,
  cloudProjectId: to.grant?.worker.projectId ?? shared?.project.id,
  requestId: suggestion?.requestId,
  adapterId: plan.adapterId,
  leftOut: plan.leftOut?.length ? plan.leftOut : undefined,
  typedId: keepUnsent(plan.chatId),
});

/** Without access to the shared project the worker refuses to move a chat it still offers. */
async function endOffer({ plan, shared, withdraws }: MoveJob) {
  if (shared) await makeWay(shared.account, shared.project, plan.chatId, withdraws, originalWorker(plan).handoffs);
}

async function transfer(job: MoveJob, record: MoveRecord, stop: AbortController): Promise<MoveOutcome> {
  const { moveId, workerId, projectId, fingerprint } = record;
  const there = fixedWorker(job.to);
  const here = originalWorker(record);
  try {
    return await runMove({
      plan: job.plan,
      link: { moveId, workerId, projectId, fingerprint },
      source: here.moves,
      destination: there.moves,
      transfer: {
        exportBundle: here.files(stop.signal).exportBundle,
        uploadBundle: there.files(stop.signal).uploadBundle,
      },
      cancelled: () => stop.signal.aborted,
      makeWay: () => endOffer(job),
      onPhase: (phase) => {
        if (phase === 'commit') {
          cancellable.delete(moveId);
          moveRecords.save({ ...record, phase: 'committing' });
        }
        updateMove(record, { kind: 'moving', phase });
      },
    });
  } finally {
    there.close();
  }
}

/** What the person sees at once. The record says what is left to do. */
function show({ suggestion }: MoveJob, record: MoveRecord, outcome: MoveOutcome) {
  if (outcome.kind === 'committed') return moveRecords.save({ ...record, phase: 'committed' });
  if (outcome.kind === 'unknown') return updateMove(record, { kind: 'checking' });
  moveRecords.save({ ...record, told: true });
  if (outcome.error !== undefined) failMove(record, describeProblem(outcome.error), suggestion);
}

const destinationLabel = ({ workerId }: MoveRecord) =>
  isWorkspace(workerId) ? workerLabel(workerId) : (knownLabel(workerId) ?? 'the other worker');

const CLOSED: Problem = { title: 'Mainframe closed before the session moved.', detail: '' };

function showSaved(record: MoveRecord) {
  const { moveId, sourceId, chatId, phase, told } = record;
  if (phase === 'cancelled' || told) return;
  const to = destinationLabel(record);
  const state: MoveState =
    phase === 'staging'
      ? { kind: 'failed', problem: CLOSED, again: choiceOf(record) }
      : phase === 'committing'
        ? { kind: 'checking' }
        : { kind: 'arriving', waiting: false };
  showMove({ moveId, sourceId, chatId, to, state });
}

/** At the start of the app, before any message box is up: every move that quitting cut short. */
export async function settleSavedMoves(): Promise<void> {
  const saved = waiting();
  saved.forEach(showSaved);
  if (!saved.length) return;
  await reloadRemoteDaemons();
  await settleWaiting();
}

/** Starts a reviewed move, and leaves a chat alone that is on its way already. */
export function startMove(job: MoveJob): void {
  const { plan, to } = job;
  const { sourceId, chatId } = plan;
  if (isUnderWay(moveOf(sourceId, chatId))) return;
  let record: MoveRecord | undefined;
  try {
    record = recordOf(job);
    holdMove(record.moveId, { workerId: sourceId, chatId }, record.owner);
    moveRecords.begin(record);
  } catch (error) {
    if (record) {
      releaseMove(record.moveId);
      forgetTyped(record.typedId);
    }
    mfToast.error(
      error instanceof MessageBusy
        ? 'Wait for the message to come back before moving this session.'
        : 'Couldn’t save your message.',
    );
    return;
  }
  const { moveId } = record;
  const stop = new AbortController();
  working.add(moveId);
  cancellable.set(moveId, stop);
  destinations.set(moveId, to);
  showMove({ moveId, sourceId, chatId, to: to.label, state: { kind: 'moving', phase: 'export' } });
  void transfer(job, record, stop).then((outcome) => {
    cancellable.delete(moveId);
    working.delete(moveId);
    show(job, record, outcome);
    tries = 0;
    return settleWaiting();
  });
}

/** Gives the chat back at once. Its copy goes once the source ruled the move out. False when it is too late. */
export function cancelMove(moveId: string): boolean {
  const stop = cancellable.get(moveId);
  if (!stop) return false;
  cancellable.delete(moveId);
  releaseMove(moveId);
  stop.abort();
  clearMove(moveId);
  return true;
}
