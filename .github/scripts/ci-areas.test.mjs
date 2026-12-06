import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize } from 'node:path';
import test from 'node:test';
import { changedPaths, selectAreas } from './ci-areas.mjs';

const cases = {
  'docs/guide.md': [],
  'packages/core-rs/crates/mainframe-server/src/lib.rs': ['daemon'],
  'packages/ui/src/App.tsx': ['static', 'ui', 'e2e'],
  'packages/mobile/App.tsx': ['static', 'mobile'],
  'packages/client-core/src/index.ts': ['static', 'ui', 'mobile'],
  'packages/core-rs/crates/mainframe-display/src/question_reply_vectors.json': ['ui', 'daemon'],
  'packages/types/fixtures/automations/cases.json': ['static', 'ui', 'mobile', 'daemon'],
  'packages/e2e/fixtures/recordings/sample.ndjson': ['e2e', 'daemon'],
  'packages/app-tauri/src-tauri/Cargo.toml': ['ui', 'shell'],
  'pnpm-lock.yaml': ['static', 'ui', 'mobile', 'e2e'],
  '.github/workflows/pr.yml': ['static', 'ui', 'mobile', 'e2e', 'daemon', 'shell'],
};

for (const [file, areas] of Object.entries(cases)) {
  test(file, () => assert.deepEqual(selectAreas([file]), areas));
}

test('invalid or unavailable change collection fails the gate', () => {
  assert.throws(() => changedPaths('--help', ''), /Expected base and head/);
  assert.throws(() => changedPaths('0'.repeat(40), '1'.repeat(40)), /merge commit parents/);
});

test('merge diff selects both sides of a rename and preserves unusual file names', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'mainframe-ci-diff-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=CI test', '-c', 'user.email=ci@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args,
  ], { cwd, encoding: 'utf8' }).trim();

  git('init', '-q', '-b', 'base');
  writeFileSync(join(cwd, 'old file'), 'rename me');
  git('add', '--', 'old file');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  git('switch', '-qc', 'topic');
  git('mv', 'old file', 'new\nfile');
  git('commit', '-qm', 'rename');
  const head = git('rev-parse', 'HEAD');
  git('switch', '-q', 'base');
  git('merge', '-q', '--no-ff', '-m', 'merge', 'topic');

  const modulePath = fileURLToPath(new URL('./ci-areas.mjs', import.meta.url));
  const result = execFileSync(process.execPath, [
    '--input-type=module', '-e',
    'const { changedPaths } = await import(process.argv[1]); console.log(JSON.stringify(changedPaths(...process.argv.slice(2))));',
    modulePath, base, head,
  ], { cwd, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(result).sort(), ['new\nfile', 'old file']);
});

const testAreas = {
  ui: ['ui'],
  'client-core': ['ui'],
  types: ['static'],
  mobile: ['mobile'],
  e2e: ['e2e'],
  'core-rs': ['daemon'],
};

function crossPackageReferences(file, pkg) {
  const anchors = [dirname(file), `packages/${pkg}`];
  const crate = file.match(/^(packages\/core-rs\/crates\/[^/]+)/);
  if (crate) anchors.push(crate[1]);
  const source = readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const literals = source.matchAll(/['"`]((?:\.\.\/)+[^'"`\s${}]+|packages\/[^'"`\s${}]+|design\/[^'"`\s${}]+)/g);
  return [...literals].flatMap(([, literal]) => {
    const paths = literal.startsWith('../')
      ? anchors.map((anchor) => normalize(join(anchor, literal)))
      : [literal];
    return paths.filter((path) => /^(packages|design)\//.test(path) &&
      path !== `packages/${pkg}` && !path.startsWith(`packages/${pkg}/`) && existsSync(path));
  });
}

test('tracked test files select their suites when cross-package inputs change', () => {
  const files = execFileSync('git', ['ls-files', '-z', 'packages']).toString().split('\0');
  const missing = new Set();
  for (const file of files) {
    const pkg = file.split('/')[1];
    if (!testAreas[pkg] || !/(?:\.test\.[cm]?[jt]sx?$|\/tests\/.*\.rs$|_tests?\.rs$)/.test(file)) continue;
    for (const path of crossPackageReferences(file, pkg)) {
      for (const area of testAreas[pkg]) {
        if (!selectAreas([path]).includes(area)) missing.add(`${file}: ${path} requires ${area}`);
      }
    }
  }
  assert.deepEqual([...missing], []);
});
