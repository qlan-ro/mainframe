import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { resolveCommentRange } from '../resolve-comment-range';

const SIXTY = Array.from({ length: 60 }, (_, i) => `L${i + 1}`).join('\n');
const FIFTY = SIXTY.split('\n').slice(0, 50).join('\n');

describe('resolveCommentRange', () => {
  it.each([
    {
      name: 'a non-empty selection over lines 1–3',
      doc: 'a\nb\nc\nd',
      sel: [0, 5],
      clicked: 1,
      expected: { startLine: 1, endLine: 3, lineContent: 'a\nb\nc' },
    },
    {
      name: 'a selection starting mid-document',
      doc: 'alpha\nbeta\ngamma',
      sel: [6, 16],
      clicked: 3,
      expected: { startLine: 2, endLine: 3, lineContent: 'beta\ngamma' },
    },
    {
      name: 'the clicked line when the selection is empty',
      doc: 'a\nb\nc',
      sel: undefined,
      clicked: 2,
      expected: { startLine: 2, endLine: 2, lineContent: 'b' },
    },
    {
      name: 'the clicked line when the selection is elsewhere',
      doc: 'a\nb\nc\nd',
      sel: [0, 3],
      clicked: 4,
      expected: { startLine: 4, endLine: 4, lineContent: 'd' },
    },
    // Triple-click puts the selection end at the next line's start; that line is not selected.
    {
      name: 'the last line when the clicked line is past the end',
      doc: 'a\nb\nc',
      sel: undefined,
      clicked: 99,
      expected: { startLine: 3, endLine: 3, lineContent: 'c' },
    },
    {
      name: 'a triple-click ending at a line start',
      doc: 'a\nb\nc',
      sel: [0, 4],
      clicked: 1,
      expected: { startLine: 1, endLine: 2, lineContent: 'a\nb' },
    },
    {
      name: 'the clicked line right after a triple-click',
      doc: 'a\nb\nc',
      sel: [2, 4],
      clicked: 3,
      expected: { startLine: 3, endLine: 3, lineContent: 'c' },
    },
    {
      name: 'the full content at exactly the 50-line cap',
      doc: FIFTY,
      sel: [0, FIFTY.length],
      clicked: 1,
      expected: { startLine: 1, endLine: 50, lineContent: FIFTY },
    },
    {
      name: 'an empty lineContent past the 50-line cap',
      doc: SIXTY,
      sel: [0, SIXTY.length],
      clicked: 1,
      expected: { startLine: 1, endLine: 60, lineContent: '' },
    },
  ])('resolves $name', ({ doc, sel, clicked, expected }) => {
    const state = EditorState.create({ doc, selection: sel && { anchor: sel[0]!, head: sel[1]! } });
    expect(resolveCommentRange(state, clicked)).toEqual(expected);
  });
});
