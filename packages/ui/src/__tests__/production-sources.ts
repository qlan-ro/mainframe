import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SRC_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function sources(dir: string): { rel: string; text: string }[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : sources(path);
    if (!/\.tsx?$/.test(entry)) return [];
    const text = readFileSync(path, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    return [{ rel: relative(SRC_ROOT, path), text }];
  });
}

/** Every production file of the UI, without its comments. */
export const PRODUCTION_SOURCES = sources(SRC_ROOT);
