import { expect, it } from 'vitest';
import { parseFileHref, resolveFileHref } from '../file-href';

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
  ['package.json:12', { path: 'package.json', line: 11, character: 0 }],
  ['README.md:5:3', { path: 'README.md', line: 4, character: 2 }],
  ['file:///a/b.ts:42:7', { path: 'file:///a/b.ts', line: 41, character: 6 }],
])('reads %s as a file', (href, target) => {
  expect(parseFileHref(href)).toEqual({ line: undefined, character: undefined, ...target });
});

it.each([
  'http://example.com',
  'https://example.com',
  'mailto:someone@example.com',
  'slack://channel',
  'tel:5551234',
  'localhost:3000',
  '#anchor',
  '?q=1',
  'example.com/page',
  '',
])('rejects "%s"', (href) => {
  expect(parseFileHref(href)).toBeNull();
});

it.each([
  ['setup.md', 'docs/guide.md', { path: 'docs/setup.md' }],
  ['./setup.md', 'docs/guide.md', { path: 'docs/setup.md' }],
  ['../README.md', 'docs/guide.md', { path: 'README.md' }],
  ['../../shared/a.md', 'docs/guide.md', { path: '../shared/a.md' }],
  ['docs/a.md', '/tmp/notes/README.md', { path: '/tmp/notes/docs/a.md' }],
  ['my%20notes/a.md#set-up', 'README.md', { path: 'my notes/a.md' }],
  ['package.json:12', 'docs/guide.md', { path: 'docs/package.json', line: 11, character: 0 }],
  ['src/a.ts#L42', 'README.md', { path: 'src/a.ts', line: 41, character: 0 }],
  ['src/a.ts#L42-L50', 'README.md', { path: 'src/a.ts' }],
  // A dot in the first folder does not make a document's relative link a hostname.
  ['v1.2/notes.md', 'README.md', { path: 'v1.2/notes.md' }],
  ['/abs/a.md', 'docs/guide.md', { path: '/abs/a.md' }],
])('reads %s inside %s as a file', (href, file, target) => {
  expect(resolveFileHref(href, file)).toEqual({ line: undefined, character: undefined, ...target });
});

it.each(['', '#install', '?q=1', 'https://example.com/a.md', 'mailto:someone@example.com'])(
  'finds no file in "%s" inside a document',
  (href) => {
    expect(resolveFileHref(href, 'docs/guide.md')).toBeNull();
  },
);
