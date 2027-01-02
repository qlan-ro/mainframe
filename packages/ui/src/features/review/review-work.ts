/** What the person did in Review and hasn't committed yet, by session. It outlasts the panel. */
import { create } from 'zustand';

/** The viewed files, each with the version it was marked on. Marking one again makes a new mark. */
export type Marks = ReadonlyMap<string, { version?: string }>;

interface Work {
  /** Only what they typed: a message from the session is written anew. */
  message?: string;
  marks?: Marks;
}

export const useReviewWork = create<Record<string, Work | undefined>>(() => ({}));

const change = (session: string, work: Work) =>
  useReviewWork.setState((all) => ({ [session]: { ...all[session], ...work } }));

export const typedMessage = (session: string) => useReviewWork.getState()[session]?.message;
export const keepMessage = (session: string, message?: string) => change(session, { message: message || undefined });
export const keepMarks = (session: string, marks: Marks) => change(session, { marks });

/** A message typed since the commit began is for the next one. */
export function workCommitted(session: string, message: string) {
  const typed = typedMessage(session);
  change(session, { marks: undefined, message: typed?.trim() === message ? undefined : typed });
}
