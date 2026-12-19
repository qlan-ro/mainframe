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
  MoveLink,
  MoveReview,
  SessionMovesApi,
} from '@qlan-ro/mainframe-client-core/api/session-moves';
import { duringMove, type MoveRecord } from './recovery';

export type SourcePort = Pick<SessionMovesApi, 'status' | 'review' | 'export' | 'commit'>;
export type DestinationPort = Pick<SessionMovesApi, 'advertise' | 'stage' | 'activate' | 'discard'>;
export type RecoveryPort = { save: (record: MoveRecord) => void; drop: (moveId: string) => void };

export interface MoveTarget {
  sourceId: string;
  chatId: string;
  workerId: string;
  projectId: string;
  adapterId: string;
  title: string;
}

export interface MovePlan extends MoveTarget {
  rows: PrivateForkRow[];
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
  recovery: RecoveryPort;
  /** Rereads the session now; throws when it is no longer eligible. */
  current: () => PrivateForkRow[];
  cancelled: () => boolean;
  onPhase?: (phase: MovePhase) => void;
}

export class MoveRefused extends Error {
  override name = 'MoveRefused';
}

const CHANGED = 'The session changed after review. Review it again.';
const sameLink = (a: MoveLink | null | undefined, b: MoveLink) =>
  !!a &&
  a.moveId === b.moveId &&
  a.workerId === b.workerId &&
  a.projectId === b.projectId &&
  a.fingerprint === b.fingerprint;
const receiptOf = (link: MoveLink) => ({ moveId: link.moveId, fingerprint: link.fingerprint });

export async function planMove(
  target: MoveTarget,
  rows: PrivateForkRow[],
  source: SourcePort,
  destination: DestinationPort,
): Promise<MovePlan> {
  const advert = await destination.advertise(target.projectId);
  const review = await source.review(target.chatId, advert);
  const { commits, staged, unstaged } = review.git;
  if ([commits, staged, unstaged].some((list) => list.items.length !== list.total))
    throw new MoveRefused(
      'There are too many changes to review. Reduce the number of files or commits before moving this session.',
    );
  const check = { advert, fingerprint: review.git.manifest.fingerprint, updatedAt: review.updatedAt };
  return { ...target, rows, review, check };
}

function unchanged(plan: MovePlan, current: () => PrivateForkRow[]) {
  if (JSON.stringify(current()) !== JSON.stringify(plan.rows)) throw new MoveRefused(CHANGED);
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

async function stage(run: RunMove, link: MoveLink) {
  const { plan, source, destination } = run;
  run.onPhase?.('export');
  const exported = await source.export(plan.chatId, plan.check);
  if (exported.manifest.fingerprint !== plan.check.fingerprint) throw new MoveRefused(CHANGED);
  if (run.cancelled()) return false;
  run.recovery.save(recordOf(plan, link, 'staging'));
  run.onPhase?.('stage');
  try {
    const receipt = await destination.stage(plan.projectId, {
      ...exported,
      moveId: link.moveId,
      adapterId: plan.adapterId,
      title: plan.title,
      rows: plan.rows,
    });
    if (receipt.moveId !== link.moveId || receipt.fingerprint !== link.fingerprint)
      throw new MoveRefused('The destination answered for a different move. Nothing moved.');
    unchanged(plan, run.current);
  } catch (error) {
    await abandon(run, link);
    throw error;
  }
  if (!run.cancelled()) return true;
  await abandon(run, link);
  return false;
}

export async function runMove(run: RunMove): Promise<MoveOutcome> {
  const { plan } = run;
  unchanged(plan, run.current);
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
  run.recovery.save(recordOf(plan, link, 'committing'));
  run.onPhase?.('commit');
  let reply: MoveLink | undefined;
  let failure: unknown;
  try {
    reply = await run.source.commit(plan.chatId, link, plan.check);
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
      status ? 'This session already moved to another worker.' : (failure as Error).message || 'The move was refused.',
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
