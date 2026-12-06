import { readdir, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const dir = new URL('../dist/transcript-embed/', import.meta.url);
const html = await readFile(new URL('transcript.html', dir), 'utf8');
const scripts = [...html.matchAll(/<(?:script\b[^>]*\bsrc|link\s+rel="modulepreload"[^>]*\bhref)="([^"]+)"/g)];
if (scripts.length === 0) throw new Error('No transcript entry scripts found');
const sizes = await Promise.all(scripts.map(async ([, path]) => gzipSync(await readFile(new URL(path, dir))).length));
const total = sizes.reduce((sum, size) => sum + size, 0);
const budget = 850_000;
console.log(`Transcript eager JavaScript: ${total} / ${budget} gzip bytes`);
if (total > budget) process.exitCode = 1;

const assets = new URL('assets/', dir);
const stylesheets = (await readdir(assets)).filter((path) => path.endsWith('.css'));
if (stylesheets.length === 0) throw new Error('No transcript stylesheets found');
for (const path of stylesheets) {
  const css = await readFile(new URL(path, assets), 'utf8');
  if (/\\:scroll-fade-(?:x|y|sticky)\b/.test(css)) {
    throw new Error(`Scroll-fade variants in ${path} bypass the WebKit mask overrides`);
  }
}
