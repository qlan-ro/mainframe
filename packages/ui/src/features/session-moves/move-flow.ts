/**
 * The J43 transfer, driven from the desktop against two workers (docs/projects/MOVES.md).
 * Commit on the source is the only switch of ownership: before it the move can be
 * cancelled and the destination import discarded; after it, never. A commit whose
 * reply is lost is settled by reading source status, never by discarding.
 */
import type { Chat, PrivateForkRow } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type {
  MoveCheck,
  MoveConversation,
  MoveLink,
  MoveReview,
  MoveTransferApi,
  MovedState,
  SessionMovesApi,
} from '@qlan-ro/mainframe-client-core/api/session-moves';
import { duringMove, type MoveRecord } from './recovery';

export type SourcePort = Pick<SessionMovesApi, 'status' | 'conversation' | 'review' | 'commit'>;
export type DestinationPort = Pick<SessionMovesApi, 'advertise' | 'stage' | 'activate' | 'discard'>;
/** Reads the bundle from the source and stores it on the destination. Neither changes who owns the chat. */
export interface TransferPort {
  exportBundle: MoveTransferApi['exportBundle'];
  uploadBundle: MoveTransferApi['uploadBundle'];
}
export type RecoveryPort = { save: (record: MoveRecord) => void; drop: (moveId: string) => void };

export interface MoveTarget {
  sourceId: string;
  /** The source worker's own link, for the note that opens the moved chat. */
  source?: string;
  chatId: string;
  workerId: string;
  projectId: string;
  adapterId: string;
  /** What the agent does first on the destination. */
  nextStep?: string;
}

export interface MovePlan extends MoveTarget {
  title: string;
  rows: PrivateForkRow[];
  /** Missing when the source is too old to say. The destination then asks before every action. */
  state?: MovedState;
  review: MoveReview;
  check: MoveCheck;
}

export type MoveOutcome =
  | { kind: 'moved'; link: MoveLink; chat: Chat }
  | { kind: 'committed'; link: MoveLink }
  | { kind: 'unconfirmed'; link: MoveLink }
  | { kind: 'cancelled' };

export type MovePhase = 'export' | 'stage' | 'commit' | 'activate';

export interface RunMove {
  plan: MovePlan;
  source: SourcePort;
  destination: DestinationPort;
  transfer: TransferPort;
  recovery: RecoveryPort;
  cancelled: () => boolean;
  /** Ends the chat's open offer to a person. It may refuse, and then nothing moves. */
  makeWay?: () => Promise<void>;
  onPhase?: (phase: MovePhase) => void;
}

export class MoveRefused extends Error {
  override name = 'MoveRefused';
}

const CHANGED = 'The chat changed while it was read. Review it again.';
const sameLink = (a: MoveLink | null | undefined, b: MoveLink) =>
  !!a &&
  a.moveId === b.moveId &&
  a.workerId === b.workerId &&
  a.projectId === b.projectId &&
  a.fingerprint === b.fingerprint;
const receiptOf = (link: MoveLink) => ({ moveId: link.moveId, fingerprint: link.fingerprint });

/** The conversation and a review of the same moment. Reading the conversation first can touch the chat. */
export async function readTogether<T extends Pick<MoveReview, 'updatedAt'>>(
  conversation: () => Promise<MoveConversation>,
  review: () => Promise<T>,
) {
  const chat = await conversation();
  const reviewed = await review();
  if (chat.updatedAt !== reviewed.updatedAt) throw new MoveRefused(CHANGED);
  return { chat, reviewed };
}

export async function planMove(
  target: MoveTarget,
  source: SourcePort,
  destination: DestinationPort,
): Promise<MovePlan> {
  const advert = await destination.advertise(target.projectId);
  const { chat, reviewed: review } = await readTogether(
    () => source.conversation(target.chatId),
    () => source.review(target.chatId, advert),
  );
  const check = { advert, fingerprint: review.git.manifest.fingerprint, updatedAt: review.updatedAt };
  return { ...target, title: chat.title, rows: chat.rows, state: chat.state, review, check };
}

function recordOf(plan: MovePlan, link: MoveLink, phase: MoveRecord['phase']): MoveRecord {
  return { ...link, sourceId: plan.sourceId, chatId: plan.chatId, phase };
}

/** Only for a move that was never committed: its import can no longer become a chat. */
async function abandon(run: RunMove, link: MoveLink) {
  try {
    await run.destination.discard(run.plan.projectId, receiptOf(link));
    run.recovery.drop(link.moveId);
  } catch {
    /* The record stays, so a later open retries the cleanup. */
  }
}

async function prepare({ plan, destination, transfer, onPhase }: RunMove, link: MoveLink, bundle: ArrayBuffer) {
  onPhase?.('stage');
  const stored = await transfer.uploadBundle(plan.projectId, link.moveId, bundle);
  if (stored.fingerprint !== link.fingerprint) throw new MoveRefused(CHANGED);
  const receipt = await destination.stage(plan.projectId, {
    manifest: plan.review.git.manifest,
    moveId: link.moveId,
    adapterId: plan.adapterId,
    title: plan.title,
    rows: plan.rows,
    branch: plan.review.git.branch ?? undefined,
    nextStep: plan.nextStep,
    source: plan.source,
    state: plan.state,
  });
  if (receipt.moveId !== link.moveId || receipt.fingerprint !== link.fingerprint)
    throw new MoveRefused('The destination answered for a different move. Nothing moved.');
}

/** Puts the reviewed chat on the destination, where it can't be used yet. False when the person cancelled. */
async function stage(run: RunMove, link: MoveLink) {
  const { plan } = run;
  run.onPhase?.('export');
  let staging = false;
  try {
    const bundle = await run.transfer.exportBundle(plan.chatId, plan.check);
    if (run.cancelled()) return false;
    run.recovery.save(recordOf(plan, link, 'staging'));
    staging = true;
    await prepare(run, link, bundle);
  } catch (error) {
    if (staging) await abandon(run, link);
    if (run.cancelled()) return false;
    throw error;
  }
  if (!run.cancelled()) return true;
  await abandon(run, link);
  return false;
}

export async function runMove(run: RunMove): Promise<MoveOutcome> {
  const { plan } = run;
  if (run.cancelled()) return { kind: 'cancelled' };
  const link: MoveLink = {
    moveId: crypto.randomUUID(),
    workerId: plan.workerId,
    projectId: plan.projectId,
    fingerprint: plan.check.fingerprint,
  };
  return duringMove(link.moveId, () => transfer(run, link));
}

async function transfer(run: RunMove, link: MoveLink): Promise<MoveOutcome> {
  const { plan } = run;
  if (!(await stage(run, link))) return { kind: 'cancelled' };
  run.onPhase?.('commit');
  try {
    await run.makeWay?.();
  } catch (error) {
    await abandon(run, link);
    throw error;
  }
  run.recovery.save(recordOf(plan, link, 'committing'));
  let reply: MoveLink | undefined;
  let failure: unknown;
  try {
    reply = await run.source.commit(plan.chatId, link, plan.check, plan.state?.settings);
  } catch (error) {
    failure = error;
  }
  if (!sameLink(reply, link)) return settle(run, link, failure);
  run.recovery.drop(link.moveId);
  return activate(run.destination, link, run.onPhase);
}

async function settle(run: RunMove, link: MoveLink, failure: unknown): Promise<MoveOutcome> {
  let status: MoveLink | null;
  try {
    status = await run.source.status(run.plan.chatId);
  } catch {
    return { kind: 'unconfirmed', link };
  }
  if (sameLink(status, link)) {
    run.recovery.drop(link.moveId);
    return activate(run.destination, link, run.onPhase);
  }
  const refused = failure instanceof ApiRequestError && failure.status >= 400 && failure.status < 500;
  if (status || refused) {
    await abandon(run, link);
    throw new MoveRefused(
      status ? 'This chat was already handed off.' : (failure as Error).message || 'The move was refused.',
    );
  }
  return { kind: 'unconfirmed', link };
}

export async function activate(
  destination: Pick<DestinationPort, 'activate'>,
  link: MoveLink,
  onPhase?: (phase: MovePhase) => void,
): Promise<MoveOutcome> {
  onPhase?.('activate');
  try {
    return { kind: 'moved', link, chat: await destination.activate(link.projectId, receiptOf(link)) };
  } catch {
    return { kind: 'committed', link };
  }
}

/** Settles a move left behind by a closed window, from the source's own record. */
export async function recoverMove(
  record: MoveRecord,
  source: Pick<SourcePort, 'status'> & Partial<Pick<SessionMovesApi, 'resolve'>>,
  destination: () => Promise<Pick<DestinationPort, 'discard'>>,
  recovery: RecoveryPort,
): Promise<MoveLink | null> {
  let status = await source.status(record.chatId);
  if (!status && source.resolve) {
    status = await source.resolve(record.chatId, receiptOf(record));
    if (status === undefined) throw new MoveRefused('Couldn’t confirm the move.');
  } else if (!status && record.phase === 'committing') return null;
  if (sameLink(status, record)) {
    recovery.drop(record.moveId);
    return status;
  }
  if (status && (!status.moveId || status.moveId === record.moveId))
    throw new MoveRefused('Check the move on its original worker.');
  await (await destination()).discard(record.projectId, receiptOf(record));
  recovery.drop(record.moveId);
  return status;
}
