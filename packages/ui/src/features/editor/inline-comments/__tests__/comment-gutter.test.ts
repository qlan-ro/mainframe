// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { EditorState, type ChangeSpec } from '@codemirror/state';
import {
  commentField,
  addCommentEffect,
  deleteCommentEffect,
  getCommentsFromState,
  AddCommentMarker,
  CommentGutterMarker,
} from '../comment-gutter';

type Add = Parameters<typeof addCommentEffect.of>[0];

function withComments(doc: string, adds: Add[]): EditorState {
  return EditorState.create({ doc, extensions: [commentField] }).update({
    effects: adds.map((a) => addCommentEffect.of(a)),
  }).state;
}

const ABC = 'alpha\nbeta\ngamma\n';
const L4 = 'L1\nL2\nL3\nL4\n';

describe('commentField', () => {
  it('adds comments at their line and deletes only the matching one', () => {
    const state = withComments(ABC, [
      { id: 'keep', line: 1, text: '' },
      { id: 'twin', line: 1, text: '' },
      { id: 'remove', line: 2, text: '' },
    ]);
    expect(getCommentsFromState(state).map((c) => [c.id, c.line])).toEqual([
      ['keep', 1],
      ['twin', 1],
      ['remove', 2],
    ]);
    expect([...state.field(commentField).widgets.keys()]).toEqual(['keep', 'twin', 'remove']);
    const after = state.update({ effects: [deleteCommentEffect.of('remove')] }).state;
    expect(getCommentsFromState(after).map((c) => c.id)).toEqual(['keep', 'twin']);
    expect([...after.field(commentField).widgets.keys()]).toEqual(['keep', 'twin']);
  });

  it.each<{ name: string; doc: string; adds: Add[]; change: ChangeSpec; expected: Record<string, [number, number]> }>([
    {
      name: 'insert above moves it down',
      doc: ABC,
      adds: [{ id: 'c', line: 2, text: '' }],
      change: { from: 0, insert: 'new line\n' },
      expected: { c: [3, 3] },
    },
    {
      name: 'delete above moves it up',
      doc: ABC,
      adds: [{ id: 'c', line: 3, text: '' }],
      change: { from: 0, to: 6 },
      expected: { c: [2, 2] },
    },
    {
      name: 'editing the same line keeps it',
      doc: ABC,
      adds: [{ id: 'c', line: 2, text: '' }],
      change: { from: 6, to: 10, insert: 'beta edited' },
      expected: { c: [2, 2] },
    },
    {
      name: 'two comments track their own lines',
      doc: L4,
      adds: [
        { id: 'A', line: 2, text: '' },
        { id: 'B', line: 4, text: '' },
      ],
      change: { from: 0, insert: 'L0\n' },
      expected: { A: [3, 3], B: [5, 5] },
    },
    {
      name: 'a two-line range moves both ends',
      doc: L4,
      adds: [{ id: 'r', line: 3, startLine: 2, text: '' }],
      change: { from: 0, insert: 'L0\n' },
      expected: { r: [3, 4] },
    },
  ])('maps anchors through edits: $name', ({ doc, adds, change, expected }) => {
    const after = withComments(doc, adds).update({ changes: change }).state;
    const actual = Object.fromEntries(getCommentsFromState(after).map((c) => [c.id, [c.startLine, c.endLine]]));
    expect(actual).toEqual(expected);
  });

  it('reuses the same widget instance across transactions so the React portal stays mounted', () => {
    const state = withComments(ABC, [{ id: 'stable', line: 2, text: '' }]);
    const before = state.field(commentField).widgets.get('stable');
    const after = state.update({ changes: { from: 0, insert: 'prefix ' } }).state;
    expect(after.field(commentField).widgets.get('stable')).toBe(before);
  });
});

describe('gutter markers', () => {
  it('distinguishes add markers by line and opens a comment from its ● marker', () => {
    const onAdd = vi.fn();
    expect(new AddCommentMarker(5, onAdd, false).eq(new AddCommentMarker(6, onAdd, false))).toBe(false);
    // Hover flips only visibility; eq must see it or CM6 never redraws the add button.
    expect(new AddCommentMarker(5, onAdd, false).eq(new AddCommentMarker(5, onAdd, true))).toBe(false);

    const onOpen = vi.fn();
    (new CommentGutterMarker('comment-42', onOpen).toDOM() as HTMLElement).click();
    expect(onOpen).toHaveBeenCalledWith('comment-42');
  });
});

it('puts the card below its line, not between the line’s number and its code', () => {
  const state = EditorState.create({ doc: 'one\ntwo\nthree', extensions: [commentField] });
  const next = state.update({ effects: addCommentEffect.of({ id: 'n', line: 2, text: '' }) }).state;
  const at: number[] = [];
  next.field(commentField).decorations.between(0, next.doc.length, (from) => void at.push(from));
  expect(at).toEqual([next.doc.line(2).to]);
});
