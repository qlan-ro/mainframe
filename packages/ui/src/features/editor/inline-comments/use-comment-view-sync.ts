import { useEffect, useMemo, useRef } from 'react';
import { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { addCommentEffect, deleteCommentEffect, getCommentsFromState } from './comment-gutter';
import type { UseFileNotesResult } from './use-file-notes';

export interface UseCommentViewSyncOptions {
  view: EditorView | null;
  model: UseFileNotesResult | undefined;
}

export interface UseCommentViewSyncResult {
  /** Merge into the view's extensions so document edits write ranges back into the model. */
  writeBackExtension: Extension;
}

export function useCommentViewSync({ view, model }: UseCommentViewSyncOptions): UseCommentViewSyncResult {
  const modelRef = useRef(model);
  modelRef.current = model;

  useEffect(() => {
    if (!view || !model) return;

    const cmIds = new Set(getCommentsFromState(view.state).map((c) => c.id));
    const modelIds = new Set(model.notes.map((n) => n.id));

    for (const note of model.notes) {
      if (cmIds.has(note.id)) continue;
      if (note.startLine > view.state.doc.lines) continue;
      view.dispatch({
        effects: [addCommentEffect.of({ id: note.id, line: note.endLine, startLine: note.startLine, text: note.text })],
      });
    }

    for (const id of cmIds) {
      if (!modelIds.has(id)) {
        view.dispatch({ effects: [deleteCommentEffect.of(id)] });
      }
    }
  }, [view, model]);

  const writeBackExtension = useMemo<Extension>(
    () =>
      EditorView.updateListener.of((update) => {
        const currentModel = modelRef.current;
        if (!currentModel || !update.docChanged) return;

        for (const comment of getCommentsFromState(update.state)) {
          const note = currentModel.notes.find((n) => n.id === comment.id);
          if (note && (note.startLine !== comment.startLine || note.endLine !== comment.endLine)) {
            currentModel.setNoteRange(comment.id, comment.startLine, comment.endLine);
          }
        }
      }),
    [],
  );

  return { writeBackExtension };
}
