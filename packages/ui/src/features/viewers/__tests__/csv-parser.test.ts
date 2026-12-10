import { describe, expect, it } from 'vitest';
import { MAX_INLINE_LINES } from '@/features/editor/inline-comments/resolve-comment-range';
import { parseCsv, sliceCsvRowSource } from '../csv-parser';

/** A body row: the source lines it starts and ends on, then its cells. */
type Row = [startLine: number, endLine: number, ...cells: string[]];
const AB = ['a', 'b'];

describe('parseCsv', () => {
  it.each<[name: string, text: string, headers: string[], rows: Row[]]>([
    [
      'LF lines',
      'a,b\n1,2\n3,4',
      AB,
      [
        [2, 2, '1', '2'],
        [3, 3, '3', '4'],
      ],
    ],
    [
      'CRLF lines',
      'a,b\r\n1,2\r\n3,4',
      AB,
      [
        [2, 2, '1', '2'],
        [3, 3, '3', '4'],
      ],
    ],
    [
      'bare-CR lines',
      'a,b\r1,2\r3,4',
      AB,
      [
        [2, 2, '1', '2'],
        [3, 3, '3', '4'],
      ],
    ],
    ['a trailing empty field', 'a,b,c\n1,2,', ['a', 'b', 'c'], [[2, 2, '1', '2', '']]],
    ['an empty field between commas', 'a,b,c\n1,,3', ['a', 'b', 'c'], [[2, 2, '1', '', '3']]],
    ['a quoted comma and an escaped quote', 'a,b\n"x, y","say ""hi"""', AB, [[2, 2, 'x, y', 'say "hi"']]],
    [
      'a quoted newline',
      'a,b\n1,2\n"x\ny",z\n5,6',
      AB,
      [
        [2, 2, '1', '2'],
        [3, 4, 'x\ny', 'z'],
        [5, 5, '5', '6'],
      ],
    ],
    ['a quoted newline in the header', '"a\nb",c\n1,2', ['a\nb', 'c'], [[3, 3, '1', '2']]],
    ['leading blank lines', '\n\na,b\n1,2', AB, [[4, 4, '1', '2']]],
    [
      'a blank line between rows',
      'a,b\n1,2\n\n3,4',
      AB,
      [
        [2, 2, '1', '2'],
        [3, 3, ''],
        [4, 4, '3', '4'],
      ],
    ],
    ['a trailing newline', 'a,b\n1,2\n', AB, [[2, 2, '1', '2']]],
    ['an empty file', '', [], []],
  ])('reads %s, keeping every row on its source lines', (_name, text, headers, rows) => {
    const parsed = parseCsv(text);
    expect(parsed.headers).toEqual(headers);
    expect(parsed.rows).toEqual(
      rows.map(([startLine, endLine, ...cells], _index) => ({ cells, _index, startLine, endLine })),
    );
  });
});

it('quotes a row’s source up to the inline cap, and nothing past it', () => {
  const source = (lines: number) => {
    const row = `"${Array.from({ length: lines }, (_, i) => `line${i}`).join('\n')}",z`;
    const text = `a,b\n${row}`;
    return { row, quoted: sliceCsvRowSource(text, parseCsv(text).rows[0]!) };
  };
  const atCap = source(MAX_INLINE_LINES);
  expect(atCap.quoted).toBe(atCap.row);
  expect(source(MAX_INLINE_LINES + 1).quoted).toBe('');
});
