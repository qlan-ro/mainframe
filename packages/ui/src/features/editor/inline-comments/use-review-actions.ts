/**
 * useReviewActions — submit-review + per-comment-send callbacks.
 *
 * Model-shaped so both useCommentGutter (a CM view + portals to tear down)
 * and the lifted useFileTabNotes hosts (a table row or a rendered block —
 * no view, no portal) can share one implementation.
 */
import { useCallback } from 'react';
import type { EditorView } from '@codemirror/view';
import type { FileNote } from './use-file-notes';
import { deleteCommentEffect } from './comment-gutter';
import { useSendReview } from './use-send-review';
import { mfToast } from '@/lib/toast';
import type { FileReview, LineCommentInput } from '@/lib/editor/format-line-comment';

interface ReviewActionsModel {
  notes: FileNote[];
  drafts: Record<string, string>;
  deleteNote: (id: string) => void;
}

interface UseReviewActionsParams {
  filePath: string | undefined;
  model: ReviewActionsModel;
  /** CM view to dispatch a delete effect on; absent for row/block hosts with no view. */
  viewRef?: React.RefObject<EditorView | null>;
  /** Closes an open widget portal for the given note id; absent for row/block hosts. */
  closePortal?: (id: string) => void;
}

export interface ReviewActions {
  handleSubmitReview: () => Promise<void>;
  handleSendOne: (noteId: string) => Promise<void>;
  removeComment: (noteId: string) => void;
}

/** What a note says to the agent, an open draft winning over the saved text; null when it is blank. */
export function noteToItem(note: FileNote, draft?: string): LineCommentInput | null {
  const comment = draft ?? note.text;
  if (!comment.trim()) return null;
  return { startLine: note.startLine, endLine: note.endLine, lineContent: note.lineContent, comment };
}

/** Sends notes as one message. False when the notes are still the only copy; toasts on skip or failure. */
export function useTrySendReview(): (reviews: readonly FileReview[]) => Promise<'sent' | 'held' | false> {
  const sendReview = useSendReview();
  return useCallback(
    async (reviews) => {
      try {
        const outcome = await sendReview(reviews);
        if (outcome === 'no-session') {
          mfToast.warning('Open a session first', {
            description: 'Comments are sent to the session that is open.',
          });
          return false;
        }
        if (outcome === 'read-only') {
          mfToast.warning('This session is read-only', {
            description: 'Comments can’t be sent to a delegated task.',
          });
          return false;
        }
        return outcome === 'empty' ? false : outcome;
      } catch (err) {
        console.warn('[editor] review send failed', err);
        mfToast.error('Failed to send review', { description: err instanceof Error ? err.message : String(err) });
        return false;
      }
    },
    [sendReview],
  );
}

export function useReviewActions({ filePath, model, viewRef, closePortal }: UseReviewActionsParams): ReviewActions {
  const trySend = useTrySendReview();

  const buildItem = useCallback((note: FileNote) => noteToItem(note, model.drafts[note.id]), [model.drafts]);

  const removeComment = useCallback(
    (noteId: string) => {
      const view = viewRef?.current;
      model.deleteNote(noteId);
      if (view) {
        view.dispatch({ effects: [deleteCommentEffect.of(noteId)] });
      }
      closePortal?.(noteId);
    },
    [model, viewRef, closePortal],
  );

  const handleSubmitReview = useCallback(async () => {
    if (!filePath) {
      console.warn('[editor] no file path, skipping review send');
      return;
    }
    const items = model.notes
      .map(buildItem)
      .filter((x): x is LineCommentInput => x !== null)
      .sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
    if (items.length === 0) return;

    // Notes go once their message is sent or held as unsent; otherwise every note and draft stays.
    if (!(await trySend([{ filePath, items }]))) return;

    for (const note of model.notes) {
      removeComment(note.id);
    }
  }, [filePath, model.notes, buildItem, trySend, removeComment]);

  const handleSendOne = useCallback(
    async (noteId: string) => {
      if (!filePath) {
        console.warn('[editor] no file path, skipping review send');
        return;
      }
      const note = model.notes.find((n) => n.id === noteId);
      if (!note) return;
      const item = buildItem(note);
      if (!item) return;

      if (!(await trySend([{ filePath, items: [item] }]))) return;

      removeComment(noteId);
    },
    [filePath, model.notes, buildItem, trySend, removeComment],
  );

  return { handleSubmitReview, handleSendOne, removeComment };
}
