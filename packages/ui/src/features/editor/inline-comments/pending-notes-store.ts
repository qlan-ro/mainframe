import { create } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

/** What was typed on some lines and is not in the message: a new comment, or an edit to one that is (same id). */
export interface PendingNote {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  lineContent: string;
  text: string;
  /** The file's text the lines were counted in, which tells later where they are. */
  source?: string;
}

interface PendingNotesState {
  bySession: Readonly<Record<string, readonly PendingNote[]>>;
  put: (session: string, note: PendingNote) => void;
  remove: (session: string, id: string) => void;
  removeBlank: (session: string, filePath: string) => void;
  clearThread: (threadId: string) => void;
}

const NO_NOTES: readonly PendingNote[] = [];

export const noteSessionKey = (threadId: string | undefined, projectId: string | undefined): string =>
  JSON.stringify([getActiveDaemon().id, threadId ?? null, projectId ?? null]);

const threadOf = (session: string): unknown => (JSON.parse(session) as unknown[])[1];
const isOf = (session: string, threadId: string): boolean =>
  threadOf(session) === threadId && (JSON.parse(session) as unknown[])[0] === getActiveDaemon().id;

export const usePendingNotesStore = create<PendingNotesState>((set) => {
  const update = (session: string, change: (notes: readonly PendingNote[]) => readonly PendingNote[]) =>
    set((s) => ({ bySession: { ...s.bySession, [session]: change(s.bySession[session] ?? NO_NOTES) } }));

  return {
    bySession: {},
    put: (session, note) =>
      update(session, (notes) =>
        notes.some(({ id }) => id === note.id)
          ? notes.map((kept) => (kept.id === note.id ? note : kept))
          : [...notes, note],
      ),
    remove: (session, id) => update(session, (notes) => notes.filter((note) => note.id !== id)),
    removeBlank: (session, filePath) =>
      update(session, (notes) => notes.filter((note) => note.filePath !== filePath || note.text.trim())),
    clearThread: (threadId) =>
      set((s) => ({
        bySession: Object.fromEntries(Object.entries(s.bySession).filter(([key]) => threadOf(key) !== threadId)),
      })),
  };
});

/** Every comment, or edit to one, that was typed for a thread and is not in its message. */
export const typedNotesOf = (threadId: string): PendingNote[] =>
  Object.entries(usePendingNotesStore.getState().bySession).flatMap(([key, notes]) =>
    isOf(key, threadId) ? notes.filter(({ text }) => text.trim()) : [],
  );

/** The threads of the open worker that have some. */
export const threadsWithTypedNotes = (): string[] =>
  Object.keys(usePendingNotesStore.getState().bySession)
    .map(threadOf)
    .filter((id): id is string => typeof id === 'string' && typedNotesOf(id).length > 0);

export const usePendingNotes = (session: string): readonly PendingNote[] =>
  usePendingNotesStore((s) => s.bySession[session] ?? NO_NOTES);
