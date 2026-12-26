import { expect, it } from 'vitest';
import { joinOutput, outputEntry } from '../launch-log';

const chunks = (text: string) => [...text].map((data) => outputEntry({ stream: 'stdout', data }));
const join = (kept: string, live: string, known: number, settle = false) =>
  joinOutput(chunks(kept), chunks(live), known, settle)
    ?.map(({ text }) => text)
    .join('');

it.each([
  ['nothing came live', 'abc', '', 0, 'abc'],
  ['the live part began before the worker was asked and went on after', 'abcd', 'cdef', 1, 'abcdef'],
  ['all of it came live and nothing after', 'ab', 'ab', 2, 'ab'],
  ['the live part began after the worker answered', 'ab', 'cd', 0, 'abcd'],
  ['the worker kept less than what came live', 'cd', 'abcde', 1, 'abcde'],
  ['equal chunks, all from before the worker was asked', 'a..', '..', 2, 'a..'],
])('joins what the worker kept and what came live: %s', (_name, kept, live, known, whole) => {
  expect(join(kept, live, known)).toBe(whole);
});

it('asks for another read when equal chunks could be old or new, and repeats none if it has to choose', () => {
  expect(join('a.', '.', 0)).toBeUndefined();
  expect(join('a.', '.', 0, true)).toBe('a.');
});

it('tells the two streams apart', () => {
  const error = outputEntry({ stream: 'stderr', data: 'x' });
  expect(joinOutput(chunks('x'), [error], 0, false)?.map(({ level }) => level)).toEqual(['info', 'error']);
});
