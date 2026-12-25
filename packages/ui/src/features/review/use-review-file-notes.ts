import { useMessageNotes } from '../editor/inline-comments/message-notes';
/** Review's notes on one file, as the model the Diff tab's gutter takes. */
import { useMemo } from 'react';
import type { UseFileNotesResult } from '@/features/editor/inline-comments/use-file-notes';
import { locateNote } from './locate-note';
import { useReviewNotesStore, useSessionReviewNotes } from './review-notes-store';

/** Typed text goes straight into the note, so there are no drafts beside it. */
const NO_DRAFTS: Record<string, string> = {};

export const CHANGED_NOTICE = 'This code has changed since you wrote the comment.';

interface FileNotesOptions {
  session: string;
  file: string;
  /** The text on screen. A note whose lines are not in it is left out. */
  text: string;
  /** False where the text on screen is not the working tree, so a difference says nothing about the file. */
  sayChanged: boolean;
}

export function useReviewFileNotes({ session, file, text, sayChanged }: FileNotesOptions): UseFileNotesResult {
  const all = useSessionReviewNotes(session);
  const model = useMemo<UseFileNotesResult>(() => {
    const { add, setText, remove } = useReviewNotesStore.getState();
    const notes = all
      .filter((note) => note.filePath === file)
      .flatMap((note) => {
        const { state, startLine, endLine } = locateNote(note, text);
        if (state === 'gone') return [];
        const notice = state === 'changed' && sayChanged ? CHANGED_NOTICE : undefined;
        return [{ ...note, startLine, endLine, notice }];
      });
    const onLine = (line: number) => notes.filter((note) => line >= note.startLine && line <= note.endLine);
    return {
      notes,
      drafts: NO_DRAFTS,
      addNote: (params) => add(session, { ...params, filePath: file, source: text }),
      editNote: (id, value) => setText(session, id, value),
      setDraft: (id, value) => setText(session, id, value),
      deleteNote: (id) => remove(session, id),
      // The diff is read-only here, so an edit never moves a note.
      setNoteRange: () => undefined,
      clearAll: () => notes.forEach((note) => remove(session, note.id)),
      getNotesForLine: onLine,
      hasNoteOnLine: (line) => onLine(line).length > 0,
    };
  }, [all, session, file, text, sayChanged]);
  return useMessageNotes(model, file, text);
}
