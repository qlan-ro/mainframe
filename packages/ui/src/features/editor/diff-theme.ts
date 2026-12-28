import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/** The colours of @codemirror/merge's own classes, from the --mf-diff-* tokens. */
const colors = EditorView.theme({
  '.cm-insertedLine': {
    backgroundColor: 'color-mix(in srgb, var(--success) 15%, transparent)',
  },
  '.cm-deletedLine': {
    backgroundColor: 'color-mix(in srgb, var(--red) 15%, transparent)',
  },
  // The merge extension's own rules name the side, so these do too.
  '&.cm-merge-b .cm-changedLine': {
    backgroundColor: 'color-mix(in srgb, var(--success) 15%, transparent)',
  },
  '&.cm-merge-a .cm-changedLine': {
    backgroundColor: 'color-mix(in srgb, var(--red) 15%, transparent)',
  },
  '.cm-changedText': {
    backgroundColor: 'color-mix(in srgb, var(--mf-diff-add-bg) 60%, transparent)',
  },
  '.cm-mergeGap': {
    borderLeft: '1px solid var(--mf-diff-add-border)',
    borderRight: '1px solid var(--mf-diff-del-border)',
  },
  '& .cm-content .cm-collapsedLines': {
    padding: '4px 10px',
    background: 'var(--muted)',
    color: 'var(--muted-foreground)',
    fontFamily: 'var(--font-sans)',
    '&:before, &:after': { content: 'none' },
  },
});

export const diffTheme = [colors, EditorState.phrases.of({ '$ unchanged lines': '$ lines not changed' })];
