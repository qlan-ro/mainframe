import { expect, it } from 'vitest';
import { formatBytes, splitMarkdownStatus } from '../viewer-status';

it.each([
  [410, '0.4 KB'],
  [253952, '248 KB'],
  [1048576, '1.0 MB'],
  [1258291, '1.2 MB'],
])('formats %i bytes as %s', (bytes, label) => {
  expect(formatBytes(bytes)).toBe(label);
});

it('splits the Markdown footer into its type and its counts', () => {
  expect(splitMarkdownStatus(320, 88)).toEqual({ left: 'Markdown · UTF-8', right: '320 words · 88 lines' });
});
