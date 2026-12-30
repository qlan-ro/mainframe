import { GutterMarker, gutter, EditorView, keymap, ViewPlugin } from '@codemirror/view';
import { Facet, StateField, StateEffect } from '@codemirror/state';
import type { EditorState, Extension } from '@codemirror/state';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { commentField } from './comment-gutter-state';
import { commentRange, draggedLinesField, dragLines } from './comment-range';
import { resolveCommentRange } from './resolve-comment-range';

/** Opens a note on lines, for a button outside the editor. */
export const commentOpener = Facet.define<(line: number, end?: number) => void>();

// ── Hovered-line StateField ──────────────────────────────────────────────────

/** StateEffect to update which 1-based line number is hovered (null = none). */
const setHoveredLine = StateEffect.define<number | null>();

/** StateField tracking the 1-based hovered line number (null when no line is hovered). */
const hoveredLineField = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setHoveredLine)) return effect.value;
    }
    return value;
  },
});

/** The line that shows the button. */
const shownLine = (state: EditorState) => state.field(draggedLinesField)?.end ?? state.field(hoveredLineField);

// ── GutterMarker for the hovered line (comment button) ────────────────────────

export class AddCommentMarker extends GutterMarker {
  private readonly line: number;
  private readonly onAdd: (line: number, end?: number) => void;
  private readonly visible: boolean;
  /** The comment that is already on the line. */
  private readonly commentId?: string;

  constructor(line: number, onAdd: (line: number, end?: number) => void, visible: boolean, commentId?: string) {
    super();
    this.commentId = commentId;
    this.line = line;
    this.onAdd = onAdd;
    this.visible = visible;
  }

  toDOM(view: EditorView): Text | Element {
    const btn = document.createElement('button');
    // Enter stands in for it there, and a tab stop per line would keep Tab from the text.
    btn.tabIndex = -1;
    btn.className = 'cm-comment-gutter-add';
    const label = this.commentId ? 'Edit comment' : 'Add comment';
    btn.setAttribute('aria-label', label);
    btn.title = this.commentId ? label : `${label} ${chordHint('workspace.comment')}`;
    btn.setAttribute('type', 'button');
    btn.style.cssText = [
      'width:15px',
      'height:15px',
      'padding:0',
      'border:none',
      'border-radius:4px',
      'background:var(--accent-fill)',
      'cursor:pointer',
      'display:inline-flex',
      'align-items:center',
      'justify-content:center',
      `opacity:${this.visible ? '1' : '0'}`,
    ].join(';');

    // White chat-bubble glyph via SVG
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '9');
    svg.setAttribute('height', '9');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'white');
    svg.setAttribute('stroke-width', '2.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    // message-square path
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z');
    svg.appendChild(path);
    btn.appendChild(svg);

    btn.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      if (this.commentId) this.onAdd(this.line);
      else dragLines(view, this.line, (end) => this.onAdd(this.line, end));
    });
    btn.addEventListener('click', (e) => {
      if (e.detail !== 0) return;
      e.stopPropagation();
      this.onAdd(this.line, this.line);
    });
    return btn;
  }

  eq(other: GutterMarker): boolean {
    return (
      other instanceof AddCommentMarker &&
      other.line === this.line &&
      other.visible === this.visible &&
      other.commentId === this.commentId
    );
  }
}

// ── Card width ───────────────────────────────────────────────────────────────

/**
 * The content is as wide as its longest line, so a card sized by it runs out of
 * sight. This gives the card the width that shows, whatever is scrolled.
 */
const visibleWidth = ViewPlugin.define((view) => {
  const measure = () =>
    view.requestMeasure({
      key: visibleWidth,
      read: () => ({ gutters: view.contentDOM.offsetLeft, pane: view.scrollDOM.clientWidth }),
      write: ({ gutters, pane }) => {
        view.dom.style.setProperty('--note-left', `${gutters}px`);
        view.dom.style.setProperty('--note-width', `${pane - gutters}px`);
      },
    });
  measure();
  return {
    update: (update) => {
      if (update.geometryChanged) measure();
    },
  };
});

// ── Lines ────────────────────────────────────────────────────────────────────

function commentOnLine(state: EditorState, lineNumber: number) {
  return state.field(commentField).anchors.find((a) => state.doc.lineAt(a.pos).number === lineNumber);
}

/** In a read-only view Enter types nothing, so it comments on the cursor's line or the selected ones. */
function commentOnEnter({ onAddComment, onOpenComment }: CommentGutterCallbacks): Extension {
  return keymap.of([
    {
      key: 'Mod-Shift-m',
      run({ state }) {
        onAddComment(state.doc.lineAt(state.selection.main.from).number);
        return true;
      },
    },
    {
      key: 'Enter',
      run({ state }) {
        if (!state.readOnly) return false;
        const line = state.doc.lineAt(state.selection.main.from).number;
        // A comment sits on the last line of its range.
        const comment = commentOnLine(state, resolveCommentRange(state, line).endLine);
        if (comment) onOpenComment(comment.id);
        else onAddComment(line);
        return true;
      },
    },
  ]);
}

// ── Extension factory ────────────────────────────────────────────────────────

export interface CommentGutterCallbacks {
  /**
   * Called when the user clicks an empty gutter cell — the host should call
   * addComment and dispatch an addCommentEffect with the returned id.
   */
  onAddComment: (line: number, end?: number) => void;
  /** Called for a line that already has a comment. */
  onOpenComment: (id: string) => void;
}

/**
 * Build the CM6 Extension set for the comment gutter.
 *
 * Returns an array of extensions so callers can spread it into
 * EditorState.create({ extensions: [...buildCommentGutter(callbacks)] }).
 */
export function buildCommentGutter(callbacks: CommentGutterCallbacks): Extension {
  const { onAddComment, onOpenComment } = callbacks;

  return [
    commentOpener.of(onAddComment),
    hoveredLineField,
    commentField,
    visibleWidth,
    commentRange,
    commentOnEnter(callbacks),
    // Track hovered line number via domEventHandlers on the scroller.
    EditorView.domEventHandlers({
      mousemove(event, view) {
        // `posAtCoords` returns null when the pointer is over the gutter margin
        // or between rendered lines. Retry with x clamped into the content area
        // (+1px past the left edge) so the hovered row still resolves when the
        // user mouses over the add-button itself (which sits in the gutter).
        let pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (pos == null) {
          const contentLeft = view.contentDOM.getBoundingClientRect().left;
          pos = view.posAtCoords({ x: contentLeft + 1, y: event.clientY });
        }
        if (pos == null) return false;
        const lineNum = view.state.doc.lineAt(pos).number;
        const current = view.state.field(hoveredLineField);
        if (current !== lineNum) {
          view.dispatch({ effects: [setHoveredLine.of(lineNum)] });
        }
        return false;
      },
      mouseleave(_event, view) {
        const current = view.state.field(hoveredLineField);
        if (current !== null) {
          view.dispatch({ effects: [setHoveredLine.of(null)] });
        }
        return false;
      },
    }),
    gutter({
      class: 'cm-comment-gutter',
      lineMarker(view, line) {
        const lineInfo = view.state.doc.lineAt(line.from);
        const hit = commentOnLine(view.state, lineInfo.number);
        const visible = shownLine(view.state) === lineInfo.number;
        const onPress = hit ? () => onOpenComment(hit.id) : onAddComment;
        return new AddCommentMarker(lineInfo.number, onPress, visible, hit?.id);
      },
      lineMarkerChange: ({ startState, state }) => shownLine(startState) !== shownLine(state),
    }),
    EditorView.theme({
      '.cm-comment-widget-host': {
        position: 'sticky',
        left: 'var(--note-left, 0)',
        width: 'var(--note-width, 100%)',
      },
      '.cm-comment-gutter': {
        order: '-1',
        width: '22px',
        borderRight: '1px solid var(--border)',
      },
      '.cm-comment-gutter .cm-gutterElement': {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      },
    }),
  ];
}
