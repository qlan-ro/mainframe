import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { contentPolicy, fileFor, headersFor, readInside } from './bundle';

const ROOT = '/app/ui';

it.each([
  ['tauri://localhost', '/app/ui/index.html'],
  ['tauri://localhost/', '/app/ui/index.html'],
  ['tauri://localhost/index.html?x=1#chat', '/app/ui/index.html'],
  ['tauri://localhost/assets/a%20b.js', '/app/ui/assets/a b.js'],
  ['tauri://localhost/../../etc/passwd', '/app/ui/etc/passwd'],
])('serves %s', (address, file) => {
  expect(fileFor(ROOT, address)).toBe(file);
});

it.each([
  'tauri://localhost/..%2f..%2fetc/passwd',
  'tauri://localhost/%2e%2e%2f%2e%2e%2fetc/passwd',
  'tauri://localhost/..%2fui-other/index.html',
  'tauri://localhost/assets/..%5c..%5cx',
  'tauri://localhost/index.html%00.js',
  'tauri://localhost/%E0%A4%A',
  'tauri://localhost/..%2f',
  'tauri://other/index.html',
  'tauri://localhost:80/index.html',
  'tauri://localhost.example.test/index.html',
  'tauri://me@localhost/index.html',
  'https://localhost/index.html',
])('serves nothing for %s', (address) => {
  expect(fileFor(ROOT, address)).toBeNull();
});

it('follows no link out of its folder', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'mf-bundle-'));
  const root = join(folder, 'ui');
  mkdirSync(root);
  writeFileSync(join(folder, 'secret'), 'secret');
  writeFileSync(join(root, 'page.html'), 'page');
  symlinkSync(join(folder, 'secret'), join(root, 'out.html'));
  symlinkSync('page.html', join(root, 'in.html'));
  const read = async (name: string) => (await readInside(root, join(root, name)))?.toString();
  expect(await read('page.html')).toBe('page');
  expect(await read('in.html')).toBe('page');
  expect(await read('out.html')).toBeUndefined();
  expect(await read('none.html')).toBeUndefined();
  rmSync(folder, { recursive: true });
});

it('has the content policy of the Tauri window, which names no frame', () => {
  const conf = resolve(import.meta.dirname, '../../../app-tauri/src-tauri/tauri.conf.json');
  const { csp } = JSON.parse(readFileSync(conf, 'utf8')).app.security as { csp: string };
  expect(contentPolicy(31500, '').replace(/frame-src [^;]+/, "frame-src 'none'")).toBe(csp);
});

it('frames only previews of a daemon, each with its path', () => {
  const sources = (domain: string) => /frame-src ([^;]+)/.exec(contentPolicy(31500, domain))![1]!.split(' ');
  const local = ['http://127.0.0.1:*/api/html-preview-document/', 'http://localhost:31500/api/html-preview-document/'];
  expect(sources('')).toEqual(local);
  expect(sources('workers.example.com')).toEqual([
    ...local,
    'https://*.workers.example.com/api/html-preview-document/',
  ]);
  for (const invalid of [
    'com',
    '*.example.com',
    '.example.com',
    'example.com/',
    'example.com; script-src *',
    '127.0.0.1',
  ])
    expect(sources(invalid), invalid).toEqual(local);
});

it('keeps hashed files for good and asks again for everything else', () => {
  const cache = (path: string) => headersFor(`tauri://localhost${path}`, path, '')['Cache-Control'];
  expect(cache('/assets/index-abc123.js')).toBe('public, max-age=31536000, immutable');
  for (const path of ['/index.html', '/', '/boot-theme.js']) expect(cache(path)).toBe('no-store');
});
