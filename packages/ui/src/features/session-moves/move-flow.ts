/**
 * The J43 transfer, driven from the desktop against two workers (docs/projects/MOVES.md).
 * Commit on the source is the only switch of ownership. Up to it the move can be cancelled, after it
 * never. Whether a commit happened is only ever read from the source, and a copy is only discarded
 * once the source ruled the move out for good.
 */
import type { MoveLeaveOut, PrivateForkRow } from '@qlan-ro/mainframe-types';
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
import type { MoveRecord } from './recovery';

export type SourcePort = Pick<SessionMovesApi, 'conversation' | 'review' | 'commit'>;
export type DestinationPort = Pick<SessionMovesApi, 'advertise' | 'stage'>;
/** Reads the bundle from the source and stores it on the destination. Neither changes who owns the chat. */
export interface TransferPort {
  exportBundle: MoveTransferApi['exportBundle'];
  uploadBundle: MoveTransferApi['uploadBundle'];
}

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
  /** New files the person leaves in the chat's folder on the source. */
  leftOut?: string[];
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
  | { kind: 'committed' }
  /** No commit was sent, or the source refused it. Without an `error` the person cancelled. */
  | { kind: 'stopped'; error?: unknown }
  /** The answer to the commit was lost. */
  | { kind: 'unknown' };

export type MovePhase = 'export' | 'stage' | 'commit';

export interface RunMove {
  plan: MovePlan;
  link: MoveLink;
  source: Pick<SourcePort, 'commit'>;
  destination: Pick<DestinationPort, 'stage'>;
  transfer: TransferPort;
  cancelled: () => boolean;
  /** Ends the chat's open offer to a person. It may refuse, and then nothing moves. */
  makeWay?: () => Promise<void>;
  /** Told before the phase begins. From `commit` on, nothing asks `cancelled` any more. */
  onPhase: (phase: MovePhase) => void;
}

export class MoveRefused extends Error {
  override name = 'MoveRefused';
}

const CHANGED = 'The session changed while it was read. Try again.';
const sameLink = (a: MoveLink | null | undefined, b: MoveLink) =>
  !!a &&
  a.moveId === b.moveId &&
  a.workerId === b.workerId &&
  a.projectId === b.projectId &&
  a.fingerprint === b.fingerprint;
export const receiptOf = ({ moveId, fingerprint }: MoveLink) => ({ moveId, fingerprint });

/** Named only when there is something to leave out, so a worker too old for it still takes every other move. */
export const leaving = (files: string[] | undefined): MoveLeaveOut => (files?.length ? { leaveOut: files } : {});

/** A worker that knows of the wish refuses what it can't keep. An older one overlooks it, and the file would travel. */
export function requireLeftOut(wanted: string[] | undefined, { leftOut }: MoveReview['git']) {
  if (wanted?.length && !leftOut)
    throw new MoveRefused('This worker can’t keep new files here yet. Update it, or let them go along.');
}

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
  const leave = leaving(target.leftOut);
  const { chat, reviewed: review } = await readTogether(
    () => source.conversation(target.chatId),
    () => source.review(target.chatId, { ...advert, ...leave }),
  );
  requireLeftOut(target.leftOut, review.git);
  const { updatedAt, git } = review;
  const check = { advert, fingerprint: git.manifest.fingerprint, updatedAt, ...leave };
  return { ...target, title: chat.title, rows: chat.rows, state: chat.state, review, check };
}

async function place({ plan, link, destination, transfer, cancelled, onPhase }: RunMove) {
  onPhase('export');
  const bundle = await transfer.exportBundle(plan.chatId, plan.check);
  if (cancelled()) return;
  onPhase('stage');
  const stored = await transfer.uploadBundle(plan.projectId, link.moveId, bundle);
  if (stored.fingerprint !== link.fingerprint) throw new MoveRefused(CHANGED);
  if (cancelled()) return;
  const receipt = await destination.stage(plan.projectId, {
    manifest: plan.review.git.manifest,
    moveId: link.moveId,
    adapterId: plan.adapterId,
    title: plan.title,
    rows: plan.rows,
    branch: plan.review.git.branch ?? undefined,
    nextStep: plan.nextStep,
    source: plan.source,
    leftOut: plan.leftOut?.length ? plan.leftOut : undefined,
    state: plan.state,
  });
  if (receipt.moveId !== link.moveId || receipt.fingerprint !== link.fingerprint)
    throw new MoveRefused('The destination answered for a different move. Nothing moved.');
}

const REFUSED = [400, 403, 404, 409, 413, 422];
/** The worker answered no. Asking again the same way won't help. */
export const isRefusal = (error: unknown): error is ApiRequestError =>
  error instanceof ApiRequestError && REFUSED.includes(error.status);

/** Runs a reviewed move up to the switch of ownership. The caller settles whatever comes back with `askSource`. */
export async function runMove(run: RunMove): Promise<MoveOutcome> {
  const { plan, link, source, cancelled, makeWay, onPhase } = run;
  try {
    await place(run);
    if (!cancelled()) await makeWay?.();
  } catch (error) {
    return { kind: 'stopped', error: cancelled() ? undefined : error };
  }
  if (cancelled()) return { kind: 'stopped' };
  onPhase('commit');
  try {
    const reply = await source.commit(plan.chatId, link, plan.check, plan.state?.settings);
    return { kind: sameLink(reply, link) ? 'committed' : 'unknown' };
  } catch (error) {
    return isRefusal(error) ? { kind: 'stopped', error } : { kind: 'unknown' };
  }
}

/** `elsewhere`: the chat moved under another ID, so this copy is spare. */
export type Verdict = { kind: 'committed' | 'elsewhere'; link: MoveLink } | { kind: 'cancelled' };

/**
 * What became of a move, in the source's words. When it knows of no commit it rules one out for good, so an
 * answer of `cancelled` holds against a commit that is still on its way. Rejects while it can't say.
 */
export async function askSource(
  source: Pick<SessionMovesApi, 'status' | 'resolve'>,
  record: MoveRecord,
): Promise<Verdict> {
  const found = (await source.status(record.chatId)) ?? (await source.resolve(record.chatId, receiptOf(record)));
  if (found === null) return { kind: 'cancelled' };
  if (found === undefined) throw new MoveRefused('Couldn’t confirm the move.');
  if (sameLink(found, record)) return { kind: 'committed', link: found };
  if (!found.moveId || found.moveId === record.moveId) throw new MoveRefused('Check the move on its original worker.');
  return { kind: 'elsewhere', link: found };
}
