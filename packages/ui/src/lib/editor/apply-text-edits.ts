import { presentableDiff } from '@codemirror/merge';
import type { EditorView } from '@codemirror/view';

/**
 * Turns a view's text into `text`, one change per edit. applyValueUpdate's single
 * span would lose the place of every comment between two edits, and a plain `diff`
 * can start an added line inside the next one, which leaves that line's comment behind.
 */
export function applyTextEdits(view: EditorView, text: string): void {
  const current = view.state.doc.toString();
  const next = view.state.toText(text).toString();
  if (current === next) return;
  const changes = presentableDiff(current, next, { scanLimit: 500 }).map(({ fromA, toA, fromB, toB }) => ({
    from: fromA,
    to: toA,
    insert: next.slice(fromB, toB),
  }));
  view.dispatch({ changes });
}
