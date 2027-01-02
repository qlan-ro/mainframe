import type { MouseEvent } from 'react';
import { closeSearchPanel, openSearchPanel } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import { commentOpener } from './inline-comments/comment-gutter';

/** The editor in a tab. In changes, the new side, which is the one that takes comments. */
function editorIn(content: HTMLElement): EditorView | null {
  const root = content.querySelector<HTMLElement>('.cm-editor.cm-merge-b') ?? content.querySelector('.cm-editor');
  return root && EditorView.findFromDOM(root as HTMLElement);
}

export function findInEditor(content: HTMLElement | null): void {
  const view = content && editorIn(content);
  if (view) openSearchPanel(view);
}

/** Closes the find bar of the editor `target` is in. False when none was open. */
export function closeFindBar(target: Element): boolean {
  const root = target.closest<HTMLElement>('.cm-editor');
  const view = root && EditorView.findFromDOM(root);
  return !!view && closeSearchPanel(view);
}

/** Opens the note under the pressed line. */
export function commentOnPressedLine(event: MouseEvent<HTMLElement>, content: HTMLElement): boolean {
  const view = editorIn(content);
  if (!view?.dom.contains(event.target as Node)) return false;
  const line = view.state.doc.lineAt(view.posAtCoords({ x: event.clientX, y: event.clientY }, false)).number;
  // The press that is being handled would take the focus back out of the note.
  setTimeout(() => view.state.facet(commentOpener)[0]?.(line, line));
  return true;
}

/** Comments on the selected lines or, from the keyboard, on the line the cursor is on. */
export function commentOnSelection(content: HTMLElement, byKeyboard: boolean): boolean {
  const view = editorIn(content);
  if (!view) return false;
  const { from, to, empty } = view.state.selection.main;
  if (empty && !byKeyboard) return false;
  const { doc } = view.state;
  view.state.facet(commentOpener)[0]?.(doc.lineAt(from).number, doc.lineAt(to).number);
  return true;
}
