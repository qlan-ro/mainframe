// What GitHub runs per area, as far as it makes sense on a shared machine. The areas come from ci-areas.mjs.
import { execFileSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { cratesToTest, selectTests } from './affected.mjs';
import { codeAreas, isCiFile } from './repo.mjs';

const RUST = 'packages/core-rs';
const JS = ['static', 'ui', 'mobile', 'e2e'];
const pnpm = (name, ...args) => ['pnpm', '--filter', `@qlan-ro/mainframe-${name}`, ...args];
const kept = ({ changed }, pattern) =>
  changed.filter(({ status, path }) => status !== 'D' && pattern.test(path)).map(({ path }) => path);
const onFiles = (command, files) => files.length > 0 && [...command, ...files];

/** The package's tests that a change can break. */
const vitest = (name) => (pr, note) => {
  const dir = `packages/${name}`;
  const affected = execFileSync('pnpm', ['exec', 'vitest', 'list', '--filesOnly', '--changed', pr.base], {
    cwd: join(pr.root, dir),
    encoding: 'utf8',
    maxBuffer: 1 << 26,
    stdio: 'pipe',
  })
    .split('\n')
    .map((line) => line.replace(/^\[\w+\] /, ''))
    .filter((line) => /\.test\.tsx?$/.test(line))
    .map((file) => relative(pr.root, resolve(pr.root, dir, file)));
  const { run, left } = selectTests(pr.repo, { dir, affected: [...new Set(affected)], changed: pr.changed });
  if (left) note(`${name}: ${left} more test files are affected`);
  return onFiles(
    pnpm(name, 'exec', 'vitest', 'run', '--maxWorkers=3'),
    run.map((file) => relative(dir, file)),
  );
};

function cargoTests({ root, changed }, note) {
  const args = ['metadata', '--no-deps', '--format-version', '1'];
  const { packages } = JSON.parse(
    execFileSync('cargo', args, { cwd: join(root, RUST), encoding: 'utf8', maxBuffer: 1 << 26 }),
  );
  const crates = packages.map(({ name, manifest_path, dependencies }) => ({
    name,
    dir: relative(root, join(manifest_path, '..')),
    dependencies: dependencies.map((dependency) => dependency.name),
  }));
  const paths = changed.map(({ path }) => path).filter((path) => codeAreas([path]).includes('daemon'));
  const { run, left } = cratesToTest(crates, paths);
  if (left.length) note(`Rust: ${left.length} more crates are affected: ${left.join(', ')}`);
  return onFiles(
    ['cargo', 'test', '--locked', '--no-fail-fast', '--lib', '--bins', '--tests'],
    run.map((name) => `--package=${name}`),
  );
}

const design = (...options) => ({
  id: 'design',
  areas: null,
  fresh: true,
  run: ({ base, noVisibleChange }) => [
    'env',
    `DESIGN_CHECK_SKIP=${Number(noVisibleChange)}`,
    'node',
    'design/tools/check.mjs',
    '--base',
    base,
    ...options,
  ],
});

const DESIGN_TESTS = { id: 'design-tests', areas: null, fresh: true, run: ['node', '--run', 'test:design'] };

/** Longer than any quick check needs, so only a stuck one is ended. */
const QUICK_MINUTES = 10;

/** What reads the boards, once more when a capture brought new ones. */
export const AFTER_CAPTURE = { name: 'New boards', minutes: QUICK_MINUTES, checks: [DESIGN_TESTS, design()] };

/**
 * `areas` null means every PR. `run` is a command, or a function that returns one, or false when nothing is affected.
 * It tells its second argument what it leaves to GitHub. A `fresh` check is never remembered. Neither is one that
 * `builds` what the other JavaScript checks of this worktree read. `minutes` is how long each check of a stage may take.
 */
export const STAGES = [
  {
    name: 'Quick checks',
    minutes: QUICK_MINUTES,
    checks: [
      { id: 'changeset', areas: null, run: ({ base }) => ['pnpm', 'exec', 'changeset', 'status', `--since=${base}`] },
      {
        id: 'lockfile',
        areas: null,
        run: ['pnpm', 'install', '--frozen-lockfile', '--ignore-scripts', '--lockfile-only'],
      },
      {
        id: 'prettier',
        areas: null,
        run: (pr) => onFiles(['pnpm', 'exec', 'prettier', '--check'], kept(pr, /\.(tsx?|json|ya?ml)$/)),
      },
      { id: 'mobile-contract', areas: ['static'], run: ['bash', 'packages/mobile/scripts/check-daemon-contract.sh'] },
      { id: 'cargo-fmt', areas: ['daemon'], cwd: RUST, run: ['cargo', 'fmt', '--check'] },
      { id: 'cargo-gate', areas: ['daemon'], run: ['bash', `${RUST}/tools/verify-gate.sh`] },
      {
        id: 'changelog-watch',
        areas: ['changelog'],
        run: ({ root }) => [
          'node',
          '--test',
          ...globSync('.agents/skills/changelog-watch/scripts/*.test.mjs', { cwd: root }),
        ],
      },
      {
        id: 'changelog-surface',
        areas: ['changelog'],
        run: ['node', '.claude/skills/changelog-watch/scripts/check-surface.mjs'],
      },
      {
        id: 'acp-schema',
        areas: ['acp-conformance'],
        cwd: 'tools/acp-conformance',
        run: ['node', 'bin/acp-conformance.mjs', 'verify'],
      },
      { id: 'workflow-tests', areas: null, run: ['node', '--run', 'test:workflows'] },
      DESIGN_TESTS,
      design('--before-capture'),
    ],
  },
  {
    name: 'Types and lint',
    heavy: true,
    checks: [
      { id: 'build-types', areas: JS, builds: true, run: ['pnpm', 'build:types'] },
      { id: 'ui-types', areas: ['static'], run: pnpm('ui', 'typecheck') },
      { id: 'client-core-types', areas: ['static'], run: pnpm('client-core', 'typecheck') },
      { id: 'mobile-types', areas: ['static'], run: pnpm('mobile', 'typecheck') },
      {
        id: 'eslint',
        areas: null,
        run: (pr) => onFiles(['pnpm', 'exec', 'eslint', '--no-warn-ignored'], kept(pr, /\.tsx?$/)),
      },
      {
        id: 'cargo-clippy',
        areas: ['daemon'],
        cwd: RUST,
        rust: true,
        run: ['cargo', 'clippy', '--locked', '--all-targets', '--', '-D', 'warnings'],
      },
      {
        id: 'shell-check',
        areas: ['shell'],
        cwd: 'packages/app-tauri/src-tauri',
        rust: true,
        env: { TAURI_CONFIG: '{"bundle":{"externalBin":[]},"build":{"frontendDist":null}}' },
        run: ['cargo', 'check', '--locked', '--all-targets'],
      },
    ],
  },
  {
    name: 'Affected tests',
    heavy: true,
    checks: [
      { id: 'types-tests', areas: ['static'], run: vitest('types') },
      { id: 'client-core-tests', areas: ['static'], run: vitest('client-core') },
      { id: 'ui-tests', areas: ['ui'], run: vitest('ui') },
      { id: 'mobile-tests', areas: ['mobile'], run: vitest('mobile') },
      { id: 'e2e-tools', areas: ['e2e'], run: pnpm('e2e', 'run', 'test:tools') },
      {
        id: 'cargo-tests',
        areas: ['daemon'],
        cwd: RUST,
        rust: true,
        env: { GIT_CONFIG_GLOBAL: '/dev/null' },
        run: cargoTests,
      },
    ],
  },
];

const PHONE = 'the phone transcript in Chromium';
export const ON_GITHUB = {
  static: ['the complete types and client-core suites', 'ESLint on unchanged files'],
  ui: ['the complete UI suite', PHONE],
  mobile: ['the complete mobile suite'],
  e2e: [PHONE],
  previews: ['the preview network tests in Chromium and WebKit'],
  daemon: ['the complete daemon suite, on Linux'],
  shell: ['the Tauri shell on Linux'],
  'computer-helper': ['the Computer Use helper on macOS'],
  'acp-conformance': ['ACP conformance against the mock daemon'],
  'acp-harness': ['the ACP harness self-tests'],
};

/** The checks of each stage that concern the PR, and what only GitHub runs. */
export function plan(paths) {
  const areas = codeAreas(paths);
  const stages = STAGES.map((stage) => ({
    ...stage,
    checks: stage.checks.filter((check) => !check.areas || check.areas.some((area) => areas.includes(area))),
  }));
  const workflows = paths.some(isCiFile) ? ['the changed workflows'] : [];
  return { stages, onGitHub: [...new Set([...areas.flatMap((area) => ON_GITHUB[area] ?? []), ...workflows])] };
}
