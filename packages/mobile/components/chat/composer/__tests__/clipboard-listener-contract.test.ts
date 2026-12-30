// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const MOBILE_ROOT = path.resolve(__dirname, '../../../..');

function listCandidateFiles(): string[] {
  const output = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'app', 'components', 'hooks', 'lib'],
    { cwd: MOBILE_ROOT, encoding: 'utf8' },
  );
  return output
    .split('\0')
    .filter((file) => file.endsWith('.ts') || file.endsWith('.tsx'))
    .filter((file) => !/__tests__\/.*\.test\./.test(file));
}

describe('addClipboardListener removal', () => {
  const files = listCandidateFiles();

  it('scans all four mobile source directories', () => {
    expect(new Set(files.map((file) => file.split('/')[0]))).toEqual(new Set(['app', 'components', 'hooks', 'lib']));
  });

  it('is called from no tracked source file outside the test suite', () => {
    const offenders = files.filter((file) =>
      readFileSync(path.join(MOBILE_ROOT, file), 'utf8').includes('addClipboardListener'),
    );

    expect(offenders).toEqual([]);
  });
});
