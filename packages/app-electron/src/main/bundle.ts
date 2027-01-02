/** What the app's page is served with. Kept free of Electron, so it can be tested everywhere. */
import { readFile, realpath } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { isAppAddress } from './address';

const PREVIEW_PATH = '/api/html-preview-document/';

const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

/** The file behind an address of the app, or null when it names none inside `root`. */
export function fileFor(root: string, address: string): string | null {
  if (!isAppAddress(address)) return null;
  let path: string;
  try {
    path = decodeURIComponent(new URL(address).pathname);
  } catch {
    return null;
  }
  if (path.includes('\0') || path.includes('\\')) return null;
  const file = join(root, path === '' || path === '/' ? 'index.html' : path);
  return file.startsWith(root + sep) ? file : null;
}

/** The content of a file from `fileFor`. Null when it is missing, or a link that leads out of `root`. */
export async function readInside(root: string, file: string): Promise<Buffer | null> {
  try {
    const [inside, real] = await Promise.all([realpath(root), realpath(file)]);
    return real.startsWith(inside + sep) ? await readFile(real) : null;
  } catch {
    return null;
  }
}

/** Each project workspace has its own host under the worker domain. */
function workspaceSource(domain: string): string[] {
  const valid = /^[a-z\d-]+(\.[a-z\d-]+)*\.[a-z]{2,}$/i.test(domain);
  return valid ? [`https://*.${domain}${PREVIEW_PATH}`] : [];
}

/** Paired workers join the frame sources together with their list. */
export function contentPolicy(port: number, workerDomain: string): string {
  const frames = [
    `http://127.0.0.1:*${PREVIEW_PATH}`,
    `http://localhost:${port}${PREVIEW_PATH}`,
    ...workspaceSource(workerDomain),
  ];
  return [
    "default-src 'self'",
    "connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:* http://localhost:* ws://localhost:* https: wss:",
    `frame-src ${frames.join(' ')}`,
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    'object-src blob:',
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function headersFor(address: string, file: string, policy: string): Record<string, string> {
  const hashed = new URL(address).pathname.startsWith('/assets/');
  return {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Content-Security-Policy': policy,
    'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
}
