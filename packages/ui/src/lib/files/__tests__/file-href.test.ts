import { expect, it } from 'vitest';
import { parseFileHref } from '../file-href';

it.each([
  ['file:///a/b.ts', { path: 'file:///a/b.ts' }],
  ['/abs/path', { path: '/abs/path' }],
  ['./x', { path: './x' }],
  ['../x', { path: '../x' }],
  ['.github/pull_request_template.md', { path: '.github/pull_request_template.md' }],
  ['.changeset/x.md', { path: '.changeset/x.md' }],
  ['a/b.ts', { path: 'a/b.ts' }],
  ['README.md', { path: 'README.md' }],
  ['/Application%20Support/foo', { path: '/Application Support/foo' }],
  // toFileRef decodes a file:// target, so decoding it here would decode twice.
  ['file:///Application%20Support/foo', { path: 'file:///Application%20Support/foo' }],
  // A 1-based :line[:col] suffix becomes a 0-based position, and :0 stays at 0.
  ['/abs/a.ts:42', { path: '/abs/a.ts', line: 41, character: 0 }],
  ['/abs/a.ts:42:7', { path: '/abs/a.ts', line: 41, character: 6 }],
  ['/abs/a.ts:0', { path: '/abs/a.ts', line: 0, character: 0 }],
  ['file:///a/b.ts:42:7', { path: 'file:///a/b.ts', line: 41, character: 6 }],
])('reads %s as a file', (href, target) => {
  expect(parseFileHref(href)).toEqual({ line: undefined, character: undefined, ...target });
});

it.each([
  'http://example.com',
  'https://example.com',
  'mailto:someone@example.com',
  'slack://channel',
  '#anchor',
  '?q=1',
  'example.com/page',
  '',
])('rejects "%s"', (href) => {
  expect(parseFileHref(href)).toBeNull();
});
