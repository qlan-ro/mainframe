/** The moves this app is carrying out, for whatever shows their chats. What a worker committed is in `status.ts`. */
import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { workerInSentence } from '@/lib/daemon/local-target';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveWorkerId } from '../projects/placement/worker-client';
import type { EarlierChoice } from './hand-off-request';
import type { MovePhase } from './move-flow';
import type { Problem } from './review-rules';

export type MoveState =
  /** Up to `commit` the person can still cancel it. */
  | { kind: 'moving'; phase: MovePhase }
  /** The original's worker hasn't said yet whether the chat moved. */
  | { kind: 'checking' }
  /** It moved and opens there. `waiting` once the other worker didn't answer. */
  | { kind: 'arriving'; waiting: boolean }
  /** It moved, but the person has to look at it before it opens there. */
  | { kind: 'held'; problem: Problem }
  /** It stayed. */
  | { kind: 'failed'; problem: Problem; again: EarlierChoice };

export interface Move {
  moveId: string;
  sourceId: string;
  chatId: string;
  /** The destination's name. */
  to: string;
  state: MoveState;
}

const keyOf = (sourceId: string, chatId: string) => JSON.stringify([sourceId, chatId]);

export const useMoves = create<{ byChat: Readonly<Record<string, Move>> }>(() => ({ byChat: {} }));

export const moveOf = (sourceId: string, chatId: string): Move | undefined =>
  useMoves.getState().byChat[keyOf(sourceId, chatId)];

export function showMove(move: Move): void {
  useMoves.setState(({ byChat }) => ({ byChat: { ...byChat, [keyOf(move.sourceId, move.chatId)]: move } }));
}

/** Only while the chat still shows this move: a newer one of the same chat stands on its own. */
export function updateMove(
  { sourceId, chatId, moveId }: Pick<Move, 'sourceId' | 'chatId' | 'moveId'>,
  state: MoveState,
) {
  const shown = moveOf(sourceId, chatId);
  if (shown?.moveId === moveId) showMove({ ...shown, state });
}

export function clearMove(moveId: string): void {
  useMoves.setState(({ byChat }) => ({
    byChat: Object.fromEntries(Object.entries(byChat).filter(([, move]) => move.moveId !== moveId)),
  }));
}

/** The chat can't be written to: it is on its way, or nobody knows yet. */
export const isUnderWay = (move: Move | undefined): boolean =>
  move !== undefined && move.state.kind !== 'failed' && move.state.kind !== 'held';

/** What a move makes of its chat in the lists: on its way, or stopped until the person looks at it. */
export type MoveMark = 'moving' | 'stopped';
export const moveMark = (move: Move | undefined): MoveMark | undefined =>
  move && (isUnderWay(move) ? 'moving' : 'stopped');

/** What stopped a move, in one line for the lists. */
export function stoppedText({ to, state }: Move): string {
  return state.kind === 'held' ? `Moved to ${workerInSentence(to)}, not opened yet` : 'Couldn’t hand off';
}

/** The move of a chat on `workerId`, or on the active worker. */
export function useMove(chatId: string | undefined, workerId?: string): Move | undefined {
  const active = useActiveWorkerId();
  return useMoves((s) => (chatId ? s.byChat[keyOf(workerId ?? active, chatId)] : undefined));
}

type Listed = { id: string; remoteId?: string };
export type StoppedOf = (session: Listed) => Move | undefined;

/** The moves from one worker that stopped, by the chat a list shows. */
export function stoppedMoves(moves: readonly Move[], workerId: string): StoppedOf {
  const stopped = moves.filter((move) => move.sourceId === workerId && moveMark(move) === 'stopped');
  return ({ id, remoteId }) => stopped.find(({ chatId }) => chatId === (remoteId ?? id));
}

export function useStoppedMoves(): StoppedOf {
  const active = useActiveWorkerId();
  const byChat = useMoves((s) => s.byChat);
  return useMemo(() => stoppedMoves(Object.values(byChat), active), [byChat, active]);
}

const onScreen = new Map<string, number>();

/** While its original is on screen the move needs no message of its own. */
export function useWatchedChat(chatId: string | undefined): void {
  useEffect(() => {
    if (!chatId) return;
    const key = keyOf(getActiveDaemon().id, chatId);
    onScreen.set(key, (onScreen.get(key) ?? 0) + 1);
    return () => void onScreen.set(key, (onScreen.get(key) ?? 1) - 1);
  }, [chatId]);
}

export const isWatched = (sourceId: string, chatId: string) => (onScreen.get(keyOf(sourceId, chatId)) ?? 0) > 0;
