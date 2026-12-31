import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, relative, resolve } from 'node:path';
import test from 'node:test';
import { PAIRS, checklistRows, citationsIn, resolveCitation } from '../../.agents/skills/changelog-watch/scripts/check-surface.mjs';
import { changedPaths, selectAreas } from './ci-areas.mjs';

const cases = {
  'docs/guide.md': [],
  'docs/research/adapters/claude/CONSUMED-SURFACE.md': ['changelog'],
  '.agents/skills/changelog-watch/SKILL.md': ['changelog'],
  'packages/core-rs/crates/mainframe-server/src/lib.rs': ['daemon', 'changelog', 'acp-conformance'],
  'packages/core-rs/crates/mainframe-server/Cargo.toml': ['daemon', 'changelog', 'acp-conformance'],
  'packages/ui/src/App.tsx': ['static', 'ui', 'e2e'],
  'packages/ui/src/styles/globals.css': ['static', 'ui', 'mobile', 'e2e'],
  'packages/ui/src/styles/domain-tokens.css': ['static', 'ui', 'mobile', 'e2e'],
  'packages/mobile/App.tsx': ['static', 'mobile'],
  'packages/client-core/src/index.ts': ['static', 'ui', 'mobile'],
  'packages/core-rs/crates/mainframe-display/src/question_reply_vectors.json': ['ui', 'daemon', 'changelog', 'acp-conformance'],
  'packages/core-rs/crates/mainframe-acp/fixtures/tool-first-replay.json': ['ui', 'daemon', 'changelog', 'acp-conformance'],
  'packages/core-rs/crates/mainframe-types/tests/fixtures/acp/binary-frame.golden.hex': ['static', 'ui', 'daemon', 'changelog', 'acp-conformance'],
  'packages/core-rs/crates/mainframe-server/src/routes/artifact_preview/picker.js': ['ui', 'daemon', 'changelog', 'acp-conformance'],
  'packages/core-rs/crates/mainframe-server/src/routes/preview_guard.js': ['previews', 'daemon', 'changelog', 'acp-conformance'],
  'packages/e2e/preview-network/pages.mjs': ['e2e', 'previews'],
  'packages/types/fixtures/automations/cases.json': ['static', 'ui', 'mobile', 'daemon'],
  'packages/e2e/fixtures/recordings/sample.ndjson': ['e2e', 'daemon'],
  'packages/app-tauri/src-tauri/Cargo.toml': ['ui', 'shell'],
  'packages/computer-use-helper/Package.swift': ['computer-helper'],
  'packages/computer-use-helper/README.md': [],
  'packages/core-rs/crates/mainframe-computer/src/service.rs': ['daemon', 'computer-helper', 'changelog', 'acp-conformance'],
  'pnpm-lock.yaml': ['static', 'ui', 'mobile', 'e2e'],
  'tools/acp-conformance/vendor/v2/schema.json': ['acp-conformance', 'acp-harness'],
  'tools/acp-conformance/smoke/runner.mjs': ['acp-conformance', 'acp-harness'],
  'docs/guides/acp-quickstart.md': ['acp-conformance', 'acp-harness'],
  'docs/guides/acp-quickstart/client.mjs': ['acp-conformance', 'acp-harness'],
  'tools/acp-conformance/README.md': [],
  '.github/workflows/pr.yml': ['static', 'ui', 'mobile', 'e2e', 'previews', 'daemon', 'shell', 'computer-helper', 'changelog', 'acp-conformance', 'acp-harness'],
};

for (const [file, areas] of Object.entries(cases)) {
  test(file, () => assert.deepEqual(selectAreas([file]), areas));
}

test('invalid or unavailable change collection fails the gate', () => {
  assert.throws(() => changedPaths('--help'), /Expected the PR head/);
  assert.throws(() => changedPaths('1'.repeat(40)), /merge commit parents/);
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
  git('switch', '-qc', 'topic');
  git('mv', 'old file', 'new\nfile');
  git('commit', '-qm', 'rename');
  const head = git('rev-parse', 'HEAD');
  git('switch', '-q', 'base');
  writeFileSync(join(cwd, 'base-only'), 'base advanced');
  git('add', '--', 'base-only');
  git('commit', '-qm', 'base advanced');
  git('merge', '-q', '--no-ff', '-m', 'merge', 'topic');

  const modulePath = fileURLToPath(new URL('./ci-areas.mjs', import.meta.url));
  const result = execFileSync(process.execPath, [
    '--input-type=module', '-e',
    'const { changedPaths } = await import(process.argv[2]); console.log(JSON.stringify(changedPaths(process.argv[3])));',
    'fixture', modulePath, head,
  ], { cwd, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(result).sort(), ['new\nfile', 'old file']);
  const output = join(cwd, 'actions-output');
  const env = { ...process.env, HEAD_SHA: head, GITHUB_OUTPUT: output };
  execFileSync(process.execPath, [modulePath], { cwd, env });
  assert.equal(readFileSync(output, 'utf8'), 'areas=[]\n');

  const wrongHead = spawnSync(process.execPath, [modulePath], {
    cwd,
    env: { ...env, HEAD_SHA: git('rev-parse', 'HEAD^1') },
    encoding: 'utf8',
  });
  assert.equal(wrongHead.status, 1);
  assert.match(wrongHead.stderr, /merge commit parents/);
  assert.equal(readFileSync(output, 'utf8'), 'areas=[]\n');
});

test('direct invocation requires the Actions output file', () => {
  const script = fileURLToPath(new URL('./ci-areas.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script], {
    env: { ...process.env, GITHUB_OUTPUT: '' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /GITHUB_OUTPUT is required/);
});

const testAreas = {
  ui: ['ui'],
  'client-core': ['static'],
  types: ['static'],
  mobile: ['mobile'],
  e2e: ['e2e'],
  'core-rs': ['daemon'],
  'app-tauri': ['shell'],
};

const tracked = execFileSync('git', ['ls-files', '-z'], { maxBuffer: 1 << 26 }).toString().split('\0');
const isTracked = (path) => tracked.some((file) => file === path || file.startsWith(`${path.replace(/\/$/, '')}/`));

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
      path !== `packages/${pkg}` && !path.startsWith(`packages/${pkg}/`) && isTracked(path));
  });
}

test('tracked source and test files select their suites when cross-package inputs change', () => {
  const files = tracked.filter((file) => file.startsWith('packages/'));
  const missing = new Set();
  for (const file of files) {
    const pkg = file.split('/')[1];
    if (!testAreas[pkg] || !/(?:\.rs$|\.(?:test|spec)\.[cm]?[jt]sx?$)/.test(file)) continue;
    if (pkg === 'e2e' && /\.spec\.[cm]?[jt]sx?$/.test(file)) continue;
    for (const path of crossPackageReferences(file, pkg)) {
      for (const area of testAreas[pkg]) {
        if (!selectAreas([path]).includes(area)) missing.add(`${file}: ${path} requires ${area}`);
      }
    }
  }
  assert.deepEqual([...missing], []);
});

test('every consumed-surface citation selects the changelog check', () => {
  for (const { doc, crate } of PAIRS) {
    const rows = checklistRows(readFileSync(doc, 'utf8'));
    assert.ok(rows.length, doc);
    for (const { id, line } of rows) {
      const citations = citationsIn(line);
      assert.ok(citations.length, id);
      for (const { file } of citations) {
        const path = relative(process.cwd(), resolveCitation(file, resolve(crate)));
        assert.ok(selectAreas([path]).includes('changelog'), `${id}: ${path}`);
      }
    }
  }
});
