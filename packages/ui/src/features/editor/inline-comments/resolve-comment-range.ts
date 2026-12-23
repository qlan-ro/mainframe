/**
 * resolve-comment-range — pure helper to determine the effective comment range.
 *
 * Reads `state.selection.main`. A selection that covers the clicked line wins;
 * otherwise the single clicked line is used.  Content is capped at 50 lines to
 * avoid sending large diffs — beyond that limit `lineContent` is `''` to signal
 * "too large to inline" (mirrors the desktop formatter behaviour).
 */
import type { EditorState } from '@codemirror/state';

export interface CommentRange {
  startLine: number;
  endLine: number;
  lineContent: string;
}

/** Quotes longer than this are dropped to avoid sending large diffs inline. */
export const MAX_INLINE_LINES = 50;

/**
 * Resolve the effective line range for a new comment.
 *
 * @param state       - Live CM6 EditorState (has `.selection` and `.doc`).
 * @param clickedLine - 1-based line number the user clicked in the gutter.
 */
export function resolveCommentRange(state: EditorState, clickedLine: number): CommentRange {
  const { main } = state.selection;
  const line = Math.max(1, Math.min(clickedLine, state.doc.lines));

  let startLine = line;
  let endLine = line;

  if (!main.empty) {
    const first = state.doc.lineAt(main.from).number;
    let last = state.doc.lineAt(main.to).number;
    // When `to` lands exactly at the START of a line and the selection spans
    // more than one line, that last line isn't actually selected — e.g.
    // triple-click selects "a\n" placing the cursor at the very start of the
    // next line.  Decrement so we don't over-count that dangling line.
    if (last > first && state.doc.lineAt(main.to).from === main.to) {
      last -= 1;
    }
    if (line >= first && line <= last) {
      startLine = first;
      endLine = last;
    }
  }

  const lineCount = endLine - startLine + 1;
  if (lineCount > MAX_INLINE_LINES) {
    return { startLine, endLine, lineContent: '' };
  }

  // Join the text of startLine..endLine with newlines.
  const lines: string[] = [];
  for (let n = startLine; n <= endLine; n++) {
    lines.push(state.doc.line(n).text);
  }

  return { startLine, endLine, lineContent: lines.join('\n') };
}
