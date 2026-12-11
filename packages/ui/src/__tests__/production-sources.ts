import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SRC_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

interface Source {
  rel: string;
  text: string;
}

function sources(dir: string, extension: RegExp): Source[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : sources(path, extension);
    if (!extension.test(entry) || /\.test\./.test(entry)) return [];
    const text = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return [{ rel: relative(SRC_ROOT, path), text: entry.endsWith('.css') ? text : text.replace(/^\s*\/\/.*$/gm, '') }];
  });
}

/** Every production file of the UI, without its comments. */
export const PRODUCTION_SOURCES = sources(SRC_ROOT, /\.tsx?$/);
/** Every production stylesheet of the UI, without its comments. */
export const PRODUCTION_STYLESHEETS = sources(SRC_ROOT, /\.css$/);
