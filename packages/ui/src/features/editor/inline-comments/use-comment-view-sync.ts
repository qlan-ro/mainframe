import { useEffect, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import type { StateEffect } from '@codemirror/state';
import {
  addCommentEffect,
  commentField,
  deleteCommentEffect,
  getCommentsFromState,
  type CommentFieldValue,
} from './comment-gutter';
import type { UseFileNotesResult } from './use-file-notes';

export interface UseCommentViewSyncOptions {
  view: EditorView | null;
  model: UseFileNotesResult | undefined;
  /** The text the model's lines are counted in. */
  source: string | undefined;
}

type Widgets = CommentFieldValue['widgets'];
const NO_WIDGETS: Widgets = new Map();

/** Puts the model's notes on their lines in the view, takes the others off, and returns the place of each. */
export function useCommentViewSync({ view, model, source }: UseCommentViewSyncOptions): Widgets {
  const [widgets, setWidgets] = useState(NO_WIDGETS);
  useEffect(() => {
    if (!view || !model) return;
    const shown = new Map(getCommentsFromState(view.state).map((c) => [c.id, c]));
    const effects: StateEffect<unknown>[] = [];
    // While someone types, the view is ahead of the model and has already moved its rows.
    const sameText = source === undefined || view.state.doc.toString() === source.replace(/\r\n?/g, '\n');
    for (const { id, startLine, endLine, text } of model.notes) {
      const at = shown.get(id);
      shown.delete(id);
      if (at && (!sameText || (at.startLine === startLine && at.endLine === endLine))) continue;
      if (startLine > view.state.doc.lines) continue;
      if (at) effects.push(deleteCommentEffect.of(id));
      effects.push(addCommentEffect.of({ id, line: endLine, startLine, text }));
    }
    for (const id of shown.keys()) effects.push(deleteCommentEffect.of(id));
    if (effects.length) view.dispatch({ effects });
    setWidgets(view.state.field(commentField).widgets);
  }, [view, model, source]);
  return widgets;
}
