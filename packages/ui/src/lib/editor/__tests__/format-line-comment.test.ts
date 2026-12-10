import { describe, expect, it } from 'vitest';
import { formatLineComment as formatDiffComment } from '../../format-line-comment';
import { formatLineComment, formatReview } from '../format-line-comment';

describe.each([
  ['editor', formatLineComment],
  ['review diff', formatDiffComment],
])('%s formatLineComment', (_owner, format) => {
  it.each([
    ['a single line', [5, 5], 'const x = 1;', 'At line 5:\n```\nconst x = 1;\n```\nwhy?'],
    ['a line range', [5, 7], 'a\nb\nc', 'At lines 5-7:\n```\na\nb\nc\n```\nwhy?'],
    ['code that holds a fence', [1, 1], 'x = `a` + ```b```', 'At line 1:\n````\nx = `a` + ```b```\n````\nwhy?'],
    ['a blank line', [2, 2], '', 'At line 2:\nwhy?'],
  ])('quotes %s', (_name, [startLine, endLine], lineContent, message) => {
    expect(format({ startLine: startLine!, endLine: endLine!, lineContent, comment: 'why?' })).toBe(message);
  });
});

it('formatReview names the file and separates its comments', () => {
  const review = formatReview('src/a.ts', [
    { startLine: 1, endLine: 1, lineContent: 'x', comment: 'one' },
    { startLine: 4, endLine: 5, lineContent: 'y\nz', comment: 'two' },
  ]);
  expect(review).toBe('File: `src/a.ts`\n\nAt line 1:\n```\nx\n```\none\n\n---\n\nAt lines 4-5:\n```\ny\nz\n```\ntwo');
});
