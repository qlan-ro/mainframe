import { Chunk } from '@codemirror/merge';
import { Text } from '@codemirror/state';
import { expect, it } from 'vitest';
import { oldSideOf } from '../room-for-notes';

const text = (...lines: string[]) => Text.of(lines);
const lineStart = (doc: Text, line: number) => (line > doc.lines ? doc.length + 1 : doc.line(line).from);

const old = text('one', 'two', 'three', 'four', 'five', 'six');
const changed = text('one', 'two', 'THREE', 'four', 'added', 'five', 'six');

it.each<[string, number, number | null]>([
  ['a line before every change', 1, 2],
  ['the line above a changed one', 2, 3],
  ['a changed line', 3, 4],
  ['the line above added ones, which have no place on the old side', 4, null],
  ['an added line', 5, 5],
  ['a line below added ones', 6, 6],
  ['the last line', 7, 7],
])('opens the room on the old side for a note on %s', (_what, note, oldLine) => {
  const at = oldSideOf(lineStart(changed, note + 1), Chunk.build(old, changed));
  expect(at).toBe(oldLine === null ? null : lineStart(old, oldLine));
});
