import { createContext, createElement, useCallback, useState, type ReactNode } from 'react';
import { useInlineComments, type CommentEntry, type AddCommentParams } from './use-inline-comments';
import { MessageNotesBar, useMessageNotes } from './message-notes';
export type FileNote = CommentEntry;
export type AddNoteParams = AddCommentParams;

export interface UseFileNotesResult {
  notes: FileNote[];
  drafts: Record<string, string>;
  addNote: (params: AddNoteParams) => string;
  editNote: (id: string, text: string) => void | boolean;
  deleteNote: (id: string) => void;
  setDraft: (id: string, text: string) => void;
  setNoteRange: (id: string, startLine: number, endLine: number) => void;
  clearAll: () => void;
  getNotesForLine: (line: number) => FileNote[];
  hasNoteOnLine: (line: number) => boolean;
}

export const SourceTabNotes = createContext<UseFileNotesResult | undefined>(undefined);

export function useFileNotes(): UseFileNotesResult {
  const {
    comments: notes,
    addComment: addNote,
    editComment: editNote,
    deleteComment,
    hasCommentOnLine: hasNoteOnLine,
    getCommentsForLine: getNotesForLine,
    setCommentRange: setNoteRange,
  } = useInlineComments();

  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const clearDraft = useCallback((id: string) => {
    setDrafts((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const deleteNote = useCallback(
    (id: string) => {
      deleteComment(id);
      clearDraft(id);
    },
    [deleteComment, clearDraft],
  );

  const setDraft = useCallback((id: string, text: string) => {
    setDrafts((prev) => ({ ...prev, [id]: text }));
  }, []);

  const clearAll = useCallback(() => {
    for (const note of notes) deleteComment(note.id);
    setDrafts({});
  }, [notes, deleteComment]);

  return {
    notes,
    drafts,
    addNote,
    editNote,
    deleteNote,
    setDraft,
    setNoteRange,
    clearAll,
    getNotesForLine,
    hasNoteOnLine,
  };
}

// ── useFileTabNotes ──────────────────────────────────────────────────────────

export interface UseFileTabNotesOptions {
  source?: string;
  /** File path for the review send; when absent, submit is a no-op with a warning. */
  filePath: string | undefined;
}

export interface UseFileTabNotesResult {
  /** The owned note set; pass to CmEditorWithComments' `model` prop for a Source mode. */
  model: UseFileNotesResult;
  /** Convenience bundle of the two props every Source host needs. */
  gutterProps: { model: UseFileNotesResult; filePath: string | undefined };
  /** One NotesSubmitBar for the whole file tab, or null when there are no notes. */
  submitBar: ReactNode;
  /** Count of notes overlapping a source line range (for a block/row's marker). */
  noteCountForLines: (startLine: number, endLine: number) => number;
  /** Marks a note as the one whose widget should be visible on a non-CM surface. */
  openNote: (id: string) => void;
  /** The note id a non-CM surface should currently render its widget for, if any. */
  openNoteId: string | null;
  /** Deletes a note without sending it. */
  removeComment: (noteId: string) => void;
}

export function useFileTabNotes({ filePath, source }: UseFileTabNotesOptions): UseFileTabNotesResult {
  const model = useMessageNotes(useFileNotes(), filePath, source);
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);

  const submitBar = createElement(MessageNotesBar);
  const noteCountForLines = useCallback(
    (startLine: number, endLine: number) =>
      model.notes.filter((note) => note.startLine <= endLine && note.endLine >= startLine).length,
    [model.notes],
  );

  const openNote = useCallback((id: string) => setOpenNoteId(id), []);

  return {
    model,
    gutterProps: { model, filePath },
    submitBar,
    noteCountForLines,
    openNote,
    openNoteId,
    removeComment: model.deleteNote,
  };
}
