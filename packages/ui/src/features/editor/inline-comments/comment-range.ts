import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, showTooltip, type Tooltip } from '@codemirror/view';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { commentField } from './comment-gutter-state';

interface DraggedLines {
  start: number;
  /** The line under the pointer, which can be above the first one. */
  end: number;
}

const setDraggedLines = StateEffect.define<DraggedLines | null>();
export const setOpenComments = StateEffect.define<readonly string[]>();

export const draggedLinesField = StateField.define<DraggedLines | null>({
  create: () => null,
  update: (value, tr) => tr.effects.reduce((now, e) => (e.is(setDraggedLines) ? e.value : now), value),
});

const openCommentsField = StateField.define<readonly string[]>({
  create: () => [],
  update: (value, tr) => tr.effects.reduce((now, e) => (e.is(setOpenComments) ? e.value : now), value),
});

const tint = Decoration.line({ class: 'cm-comment-line' });

/** One line says enough by itself, with the button or the box beside it. */
function tintedLines(state: EditorState) {
  const lines = new Set<number>();
  const add = (first: number, last: number) => {
    if (first < last) for (let n = first; n <= last; n++) lines.add(n);
  };
  const dragged = state.field(draggedLinesField);
  if (dragged) add(Math.min(dragged.start, dragged.end), Math.max(dragged.start, dragged.end));
  const open = state.field(openCommentsField);
  for (const { id, startPos, pos } of state.field(commentField).anchors)
    if (open.includes(id)) add(state.doc.lineAt(startPos).number, state.doc.lineAt(pos).number);
  return Decoration.set([...lines].sort((a, b) => a - b).map((n) => tint.range(state.doc.line(n).from)));
}

function rangeTooltip(state: EditorState): Tooltip | null {
  const dragged = state.field(draggedLinesField);
  if (!dragged || dragged.start === dragged.end) return null;
  const { start, end } = dragged;
  return {
    pos: state.doc.line(end).from,
    above: false,
    create() {
      const dom = document.createElement('div');
      dom.className = 'cm-comment-range';
      const label = document.createElement('div');
      label.className =
        'mt-1.5 flex gap-1.5 rounded-[7px] bg-tooltip px-[9px] py-[5px] font-sans text-meta text-tooltip-foreground shadow-tooltip';
      label.textContent = `Comment on lines ${Math.min(start, end)}–${Math.max(start, end)}`;
      const chord = document.createElement('span');
      chord.className = 'opacity-60';
      chord.textContent = chordHint('workspace.comment');
      label.append(chord);
      dom.append(label);
      return { dom };
    },
  };
}

/** Follows the pointer from the pressed button until it is let go. */
export function dragLines(view: EditorView, start: number, onDone: (end: number) => void) {
  let end = start;
  const follow = ({ clientY }: MouseEvent) => {
    const pos = view.posAtCoords({ x: view.contentDOM.getBoundingClientRect().left + 1, y: clientY });
    const line = pos == null ? end : view.state.doc.lineAt(pos).number;
    if (line === end) return;
    end = line;
    view.dispatch({ effects: setDraggedLines.of({ start, end }) });
  };
  const move = (event: MouseEvent) => view.dom.isConnected && follow(event);
  view.dispatch({ effects: setDraggedLines.of({ start, end }) });
  window.addEventListener('mousemove', move);
  window.addEventListener(
    'mouseup',
    (event) => {
      window.removeEventListener('mousemove', move);
      if (!view.dom.isConnected) return;
      follow(event);
      view.dispatch({ effects: setDraggedLines.of(null) });
      onDone(end);
    },
    { once: true },
  );
}

export const commentRange: Extension = [
  draggedLinesField,
  openCommentsField,
  EditorView.decorations.compute([draggedLinesField, openCommentsField, commentField], tintedLines),
  showTooltip.compute([draggedLinesField], rangeTooltip),
  EditorView.theme({
    '.cm-line.cm-comment-line': { backgroundColor: 'color-mix(in srgb, var(--primary) 12%, transparent)' },
    '.cm-tooltip.cm-comment-range': { border: 'none', backgroundColor: 'transparent' },
  }),
];
