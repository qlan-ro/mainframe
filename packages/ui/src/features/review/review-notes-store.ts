/**
 * The notes written in Review and not sent yet, in memory.
 *
 * They live here and not in the panel, so they outlast it. Keyed by worker,
 * session and project: a note goes to the session it was written in, about the
 * files it was written on.
 */
import { create } from 'zustand';
import type { AddNoteParams, FileNote } from '@/features/editor/inline-comments/use-file-notes';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

export interface ReviewNote extends FileNote {
  filePath: string;
  /** The file's text the note was written on, which tells later whether its lines are still there. */
  source: string;
}

interface ReviewNotesState {
  bySession: Readonly<Record<string, readonly ReviewNote[]>>;
  add: (session: string, note: AddNoteParams & Pick<ReviewNote, 'filePath' | 'source'>) => string;
  setText: (session: string, id: string, text: string) => void;
  remove: (session: string, id: string) => void;
  /** Takes out what was sent. A note edited since then stays. */
  removeSent: (session: string, sent: readonly ReviewNote[]) => void;
}

const NO_NOTES: readonly ReviewNote[] = [];

export const reviewSessionKey = (threadId: string | undefined, projectId: string | undefined): string =>
  JSON.stringify([getActiveDaemon().id, threadId ?? null, projectId ?? null]);

export const useReviewNotesStore = create<ReviewNotesState>((set) => {
  const update = (session: string, change: (notes: readonly ReviewNote[]) => readonly ReviewNote[]) =>
    set((s) => ({ bySession: { ...s.bySession, [session]: change(s.bySession[session] ?? NO_NOTES) } }));

  return {
    bySession: {},
    add: (session, note) => {
      const id = `review-note-${crypto.randomUUID()}`;
      update(session, (notes) => [...notes, { ...note, id, text: '' }]);
      return id;
    },
    setText: (session, id, text) =>
      update(session, (notes) => notes.map((note) => (note.id === id ? { ...note, text } : note))),
    remove: (session, id) => update(session, (notes) => notes.filter((note) => note.id !== id)),
    removeSent: (session, sent) =>
      update(session, (notes) => notes.filter(({ id, text }) => !sent.some((s) => s.id === id && s.text === text))),
  };
});

export const reviewNotesOf = (session: string): readonly ReviewNote[] =>
  useReviewNotesStore.getState().bySession[session] ?? NO_NOTES;

export const useSessionReviewNotes = (session: string): readonly ReviewNote[] =>
  useReviewNotesStore((s) => s.bySession[session] ?? NO_NOTES);
