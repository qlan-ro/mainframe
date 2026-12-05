// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const REPO_ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], {
  cwd: __dirname,
  encoding: 'utf8',
}).trim();

const WRAPPER_PATH = 'components/ui/text.tsx';

function listCandidateFiles(): string[] {
  const output = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'app', 'components'],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  return output
    .split('\n')
    .filter((line) => line.endsWith('.tsx'))
    .filter((line) => line !== WRAPPER_PATH);
}

function findRawReactNativeTextImports(file: string): string[] {
  const source = readFileSync(path.join(REPO_ROOT, file), 'utf8');
  const importRegex = /import\s+(type\s+)?\{([^}]*)\}\s*from\s*['"]react-native['"]/g;
  const offenders: string[] = [];

  for (const match of source.matchAll(importRegex)) {
    const isTypeOnlyImport = Boolean(match[1]);
    if (isTypeOnlyImport) continue;

    for (const rawSpecifier of match[2].split(',')) {
      const specifier = rawSpecifier.trim();
      if (!specifier || specifier.startsWith('type ')) continue;

      const importedName = specifier.split(/\s+as\s+/)[0].trim();
      if (importedName === 'Text' || importedName === 'TextInput') {
        offenders.push(importedName);
      }
    }
  }

  return offenders;
}

describe('Text/TextInput import migration', () => {
  it('never imports Text or TextInput as a value from react-native', () => {
    const violations = listCandidateFiles()
      .map((file) => ({ file, offenders: findRawReactNativeTextImports(file) }))
      .filter((entry) => entry.offenders.length > 0);

    const message = violations
      .map(
        (v) =>
          `${v.file}: imports ${v.offenders.join(', ')} from 'react-native' — import from 'components/ui/text' instead`,
      )
      .join('\n');

    expect(violations, message).toEqual([]);
  });
});
