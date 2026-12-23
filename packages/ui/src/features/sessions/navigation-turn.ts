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

/** The pick arrived, or it failed. */
export const endOpening = () => useOpening.setState({ session: null });

/** What the person picked is not the open chat: it is on its way, or something else has the main column. */
export function useIsSelectionElsewhere(chatId?: string): boolean {
  const opening = useOpening((s) => s.session != null && s.session.chatId !== chatId);
  return useColumnGuest() != null || opening;
}
