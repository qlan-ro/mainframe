#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;

const TARGET_DIRS = ['components/ui', 'theme', 'app/gallery'];
const EXCLUDE_FILES = new Set([join(ROOT, 'theme', 'tokens.ts')]);
const FILE_EXTS = new Set(['.ts', '.tsx', '.css']);

const HEX_RE = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const RGBA_RE = /rgba?\(/g;

function walk(dir, files) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '__tests__') continue;
      walk(full, files);
    } else if (FILE_EXTS.has(entry.name.slice(entry.name.lastIndexOf('.')))) {
      files.push(full);
    }
  }
  return files;
}

function findOffenses(file) {
  const offenses = [];
  const content = readFileSync(file, 'utf8');
  const lines = content.split('\n');
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
    if (HEX_RE.test(line) || RGBA_RE.test(line)) {
      offenses.push({ file, line: i + 1, text: trimmed });
    }
    HEX_RE.lastIndex = 0;
    RGBA_RE.lastIndex = 0;
  });
  return offenses;
}

function main() {
  const files = [];
  for (const dir of TARGET_DIRS) {
    walk(join(ROOT, dir), files);
  }

  const offenses = [];
  for (const file of files) {
    if (EXCLUDE_FILES.has(file)) continue;
    if (statSync(file).isDirectory()) continue;
    offenses.push(...findOffenses(file));
  }

  if (offenses.length > 0) {
    console.error('Found raw color literals outside theme/tokens.ts:');
    for (const o of offenses) {
      console.error(`  ${relative(ROOT, o.file)}:${o.line}: ${o.text}`);
    }
    process.exit(1);
  }

  console.log('check-tokens: no raw color literals found.');
}

main();
