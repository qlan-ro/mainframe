import { type MergeView, uncollapseUnchanged } from '@codemirror/merge';
import { EditorView } from '@codemirror/view';

export function enableFoldKeys(root: HTMLElement) {
  const prepare = () =>
    root.querySelectorAll<HTMLElement>('.cm-collapsedLines').forEach((row) => {
      row.tabIndex = 0;
    });
  function expand(event: KeyboardEvent) {
    const target = event.target;
    if (event.key !== 'Enter' || !(target instanceof HTMLElement) || !target.matches('.cm-collapsedLines')) return;
    event.preventDefault();
    event.stopPropagation();
    target.click();
  }
  const observer = new MutationObserver(prepare);
  observer.observe(root, { childList: true, subtree: true });
  root.addEventListener('keydown', expand, true);
  prepare();
  return () => {
    observer.disconnect();
    root.removeEventListener('keydown', expand, true);
  };
}

function folds(view: EditorView) {
  const ranges: { from: number; to: number }[] = [];
  for (const deco of view.state.facet(EditorView.decorations)) {
    if (typeof deco === 'function') continue;
    deco.between(0, view.state.doc.length, (from, to, value) => {
      if (value.spec.widget?.type === 'collapsed-unchanged-code') ranges.push({ from, to });
    });
  }
  return ranges;
}

export function revealComments(merge: MergeView, ranges: readonly { startLine: number; endLine: number }[]) {
  const { a, b } = merge;
  const left = folds(a);
  const right = folds(b);
  right.forEach(({ from, to }, index) => {
    const other = left[index];
    if (
      !other ||
      !ranges.some(
        ({ startLine, endLine }) =>
          endLine >= b.state.doc.lineAt(from).number && startLine <= b.state.doc.lineAt(to).number,
      )
    )
      return;
    a.dispatch({ effects: uncollapseUnchanged.of(other.from) });
    b.dispatch({ effects: uncollapseUnchanged.of(from) });
  });
}
