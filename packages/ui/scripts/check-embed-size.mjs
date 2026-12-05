import { readFile } from 'node:fs/promises';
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
