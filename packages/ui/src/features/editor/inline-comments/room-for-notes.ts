import type { Chunk, MergeView } from '@codemirror/merge';
import { RangeSetBuilder, StateEffect, StateField, type Text } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { commentField } from './comment-gutter-state';

/** A merge view evens out its sides only where a change ends, so the lines after a note would stay apart until there. */

export interface NoteRoom {
  /** Where the room opens on the old side: before the line after the note's. */
  at: number;
  height: number;
}

class Room extends WidgetType {
  constructor(private readonly height: number) {
    super();
  }
  eq(other: Room) {
    return other.height === this.height;
  }
  toDOM() {
    const room = document.createElement('div');
    room.className = 'cm-note-room';
    room.style.height = `${this.height}px`;
    return room;
  }
  get estimatedHeight() {
    return this.height;
  }
}

const setRooms = StateEffect.define<DecorationSet>();
export const roomField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(rooms, { effects, changes }) {
    for (const effect of effects) if (effect.is(setRooms)) return effect.value;
    return rooms.map(changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The old side's start of the line after a note; null where the merge view makes the room itself. */
export function oldSideOf(next: number, chunks: readonly Chunk[]): number | null {
  let shift = 0;
  for (const { fromA, toA, fromB, toB } of chunks) {
    if (next < fromB) break;
    // At the start of added lines, the old side goes on below them.
    if (next === fromB) return fromA === toA ? null : next + shift;
    if (next < toB) return null;
    shift = toA - toB;
  }
  return next + shift;
}

function rooms(notes: readonly NoteRoom[], doc: Text): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { at, height } of notes) {
    const place = Math.min(at, doc.length);
    builder.add(
      place,
      place,
      Decoration.widget({ widget: new Room(height), block: true, side: at > doc.length ? 1 : -1 }),
    );
  }
  return builder.finish();
}

function notesOf({ b, chunks }: MergeView, known: Map<string, number>): NoteRoom[] {
  const field = b.state.field(commentField, false);
  if (!field) return [];
  return field.anchors
    .flatMap(({ id, pos }) => {
      const host = field.widgets.get(id)?.hostElement;
      // Off screen it isn't in the document and keeps the height it had.
      if (host?.isConnected) known.set(id, host.getBoundingClientRect().height);
      const height = known.get(id);
      const at = oldSideOf(b.state.doc.lineAt(pos).to + 1, chunks);
      return height && at !== null ? [{ at, height }] : [];
    })
    .sort((one, other) => one.at - other.at);
}

/** For the new side: gives the old side the same room under a line as each note takes. */
export function makeRoomForNotes(view: () => MergeView | null) {
  const known = new Map<string, number>();
  let shown = '[]';
  return EditorView.updateListener.of((update) => {
    const moved = update.startState.field(commentField, false) !== update.state.field(commentField, false);
    if (!moved && !update.heightChanged && !update.docChanged) return;
    update.view.requestMeasure({
      key: known,
      read: () => {
        const merge = view();
        return merge && notesOf(merge, known);
      },
      write: (notes) => {
        const next = JSON.stringify(notes ?? []);
        const merge = view();
        if (!merge || !notes || next === shown) return;
        shown = next;
        // CodeMirror takes no updates while it writes a measure.
        queueMicrotask(() => {
          if (!merge.dom.isConnected) return;
          merge.a.dispatch({ effects: setRooms.of(rooms(notes, merge.a.state.doc)) });
          // Changes nothing, but has the sides compared again.
          merge.reconfigure({});
        });
      },
    });
  });
}
