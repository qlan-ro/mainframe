// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const REPO_ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], {
  cwd: __dirname,
  encoding: 'utf8',
}).trim();

function listCandidateFiles(): string[] {
  const output = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'app', 'components', 'hooks', 'lib'],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  return output
    .split('\n')
    .filter((file) => file.endsWith('.ts') || file.endsWith('.tsx'))
    .filter((file) => !/__tests__\/.*\.test\./.test(file));
}

describe('addClipboardListener removal', () => {
  it('is called from no tracked source file outside the test suite', () => {
    const offenders = listCandidateFiles().filter((file) =>
      readFileSync(path.join(REPO_ROOT, file), 'utf8').includes('addClipboardListener'),
    );

    expect(offenders).toEqual([]);
  });
});
