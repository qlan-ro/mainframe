import { describe, expect, it } from 'vitest';
import { formatLineComment, formatReview, formatReviews } from '../format-line-comment';

describe('formatLineComment', () => {
  it.each([
    ['a single line', [5, 5], 'const x = 1;', 'At line 5:\n```\nconst x = 1;\n```\nwhy?'],
    ['a line range', [5, 7], 'a\nb\nc', 'At lines 5-7:\n```\na\nb\nc\n```\nwhy?'],
    ['code that holds a fence', [1, 1], 'x = `a` + ```b```', 'At line 1:\n````\nx = `a` + ```b```\n````\nwhy?'],
    ['a blank line', [2, 2], '', 'At line 2:\nwhy?'],
  ])('quotes %s', (_name, [startLine, endLine], lineContent, message) => {
    expect(formatLineComment({ startLine: startLine!, endLine: endLine!, lineContent, comment: 'why?' })).toBe(message);
  });
});

it('formatReview names the file and separates its comments', () => {
  const review = formatReview('src/a.ts', [
    { startLine: 1, endLine: 1, lineContent: 'x', comment: 'one' },
    { startLine: 4, endLine: 5, lineContent: 'y\nz', comment: 'two' },
  ]);
  expect(review).toBe('File: `src/a.ts`\n\nAt line 1:\n```\nx\n```\none\n\n---\n\nAt lines 4-5:\n```\ny\nz\n```\ntwo');
});

it('formatReviews keeps one file a review card, and heads several so the card does not swallow them', () => {
  const note = (line: number, comment: string) => ({ startLine: line, endLine: line, lineContent: '', comment });
  const a = { filePath: 'a.ts', items: [note(9, 'later'), note(2, 'sooner')] };
  const b = { filePath: 'b.ts', items: [note(1, 'other')] };
  const first = 'File: `a.ts`\n\nAt line 2:\nsooner\n\n---\n\nAt line 9:\nlater';
  expect(formatReviews([a])).toBe(first);
  expect(formatReviews([a, b])).toBe(`**Code annotations**\n\n${first}\n\nFile: \`b.ts\`\n\nAt line 1:\nother`);
  expect(formatReviews([], 'just text')).toBe('just text');
});
