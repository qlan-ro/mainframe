/**
 * One turn for everything a person can pick: a session anywhere, Home, a draft.
 * Opening on another worker takes a while, so each step checks that its turn is
 * still the latest. The last pick decides where the app ends up.
 */
import { create } from 'zustand';
import { leaveColumnGuest, useColumnGuest } from './new-thread/column-guest';

/** A chat on any of this person's workers. */
export interface SessionRef {
  workerId: string;
  projectId: string;
  chatId: string;
}

export const sameSession = (a: SessionRef | null | undefined, b: SessionRef) =>
  a?.workerId === b.workerId && a.chatId === b.chatId;

let latest = 0;

/** The session on another worker that is on its way to the screen. */
export const useOpening = create<{ session: SessionRef | null }>(() => ({ session: null }));

/** Starts a move and ends any earlier one. The answer says whether this is still the last thing picked. */
export function takeTurn(session: SessionRef | null = null): () => boolean {
  const turn = ++latest;
  leaveColumnGuest();
  useOpening.setState({ session });
  return () => turn === latest;
}

/** Whether anything has been picked since, without picking. */
export function watchTurn(): () => boolean {
  const turn = latest;
  return () => turn === latest;
}

/** Something else was picked and is already on screen. */
export function endTurn(): void {
  latest++;
  endOpening();
}

type Reopening = { threadId: string; nothingPicked: () => boolean } | null;
const isReopening = (last: Reopening, threadId: string | null | undefined) =>
  last != null && last.threadId === threadId && last.nothingPicked();

let reopening: Reopening = null;
let composerToCome: Reopening = null;

/** The app opens a worker's last session by itself, which is not a pick. */
export function markReopening(threadId: string): void {
  reopening = composerToCome = { threadId, nothingPicked: watchTurn() };
}

/** Whether the app opened this session by itself. Asked once per session that opens. */
export function wasReopened(threadId: string | null): boolean {
  const last = reopening;
  reopening = null;
  return isReopening(last, threadId);
}

/** Whether a composer that mounts now leaves the keyboard where the person has it: the app opened its session by itself. */
export function leavesFocus(threadId: string | undefined): boolean {
  const at = document.activeElement;
  return at != null && at !== document.body && isReopening(composerToCome, threadId);
}

/** The session has its composer. One that mounts for it later was asked for. */
export function composerCame(threadId: string | undefined): void {
  if (composerToCome?.threadId === threadId) composerToCome = null;
}

/** The pick arrived, or it failed. */
export const endOpening = () => useOpening.setState({ session: null });

/** What the person picked is not the open chat: it is on its way, or something else has the main column. */
export function useIsSelectionElsewhere(chatId?: string): boolean {
  const opening = useOpening((s) => s.session != null && s.session.chatId !== chatId);
  return useColumnGuest() != null || opening;
}
