import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { selectAreas } from '../../.github/scripts/ci-areas.mjs';
import { cratesToTest, selectTests } from './affected.mjs';
import { ON_GITHUB, STAGES, plan } from './checks.mjs';
import { failedTests } from './failures.mjs';
import { repository } from './repo.mjs';
import { testRepo } from './test-repo.mjs';

const ALWAYS = ['changeset', 'lockfile', 'prettier', 'workflow-tests', 'design-tests', 'design', 'eslint'];
const plans = {
  '.github/workflows/pr.yml': [],
  'packages/app-tauri/src-tauri/src/main.rs': ['shell-check', 'build-types', 'ui-tests'],
};
for (const [path, expected] of Object.entries(plans)) {
  test(`checks for ${path}`, () => {
    const found = plan([path]).stages.flatMap(({ checks }) => checks.map(({ id }) => id));
    assert.deepEqual(found.sort(), [...ALWAYS, ...expected].sort());
  });
}

test('every area of the PR workflow is checked here or named as left to GitHub', () => {
  const checked = STAGES.flatMap(({ checks }) => checks.flatMap(({ areas }) => areas ?? []));
  const known = [...checked, ...Object.keys(ON_GITHUB)];
  const areas = selectAreas(['.github/workflows/pr.yml']);
  assert.ok(areas.length);
  assert.deepEqual(
    areas.filter((area) => !known.includes(area)),
    [],
  );
});

test('names what only GitHub runs', () => {
  assert.deepEqual(plan(['docs/guide.md']).onGitHub, []);
  assert.match(plan(['packages/core-rs/Cargo.toml']).onGitHub.join(), /complete daemon suite/);
  assert.match(plan(['packages/types/src/a.ts']).onGitHub.join(), /types and client-core suites/);
  assert.match(plan(['.github/workflows/pr.yml']).onGitHub.join(), /changed workflows/);
});

test('the suites that use the shared types run on their source, where Vitest sees a change', () => {
  for (const name of ['client-core', 'ui', 'mobile']) {
    const config = readFileSync(new URL(`../../packages/${name}/vitest.config.ts`, import.meta.url), 'utf8');
    assert.match(config, /'@qlan-ro\/mainframe-types': .*types\/src\/index\.ts'/, name);
  }
});

test('runs the closest affected tests, those of a changed type and every test that reads files', (t) => {
  const { cwd, commit } = testRepo(t);
  const read = "import { readFileSync } from 'node:fs';";
  commit({
    'packages/types/src/label.ts': 'export const label = 1;\n',
    'packages/ui/src/a/a.test.ts': '',
    'packages/ui/src/b/Divider.tsx': "import { label } from 'types';",
    'packages/ui/src/b/__tests__/Divider.test.tsx': '',
    'packages/ui/src/__tests__/production-sources.ts': read,
    'packages/ui/src/__tests__/token-audit.test.ts': "import { SOURCES } from './production-sources';",
    'packages/ui/src/c/fixture.test.ts': read,
  });
  const [a, divider] = ['packages/ui/src/a/a.test.ts', 'packages/ui/src/b/__tests__/Divider.test.tsx'];
  const readers = ['packages/ui/src/__tests__/token-audit.test.ts', 'packages/ui/src/c/fixture.test.ts'];
  const select = (path, limit) =>
    selectTests(repository(cwd), {
      dir: 'packages/ui',
      affected: [a, divider],
      changed: [{ status: 'M', path }],
      limit,
    });
  assert.deepEqual(select('packages/types/src/label.ts', 2), { run: [a, divider, ...readers], left: 0 });
  assert.deepEqual(select('packages/types/src/label.ts', 1), { run: [divider, ...readers], left: 1 });
  assert.deepEqual(select('packages/ui/src/a/a.ts', 1), { run: [a, ...readers], left: 1 });
});

test('tests a changed crate and its few direct users, and names every other crate it reaches', () => {
  const crate = (name, ...dependencies) => ({ name, dir: `packages/core-rs/crates/${name}`, dependencies });
  const crates = [
    crate('types'),
    ...['a', 'b', 'c', 'd', 'e'].map((name) => crate(name, 'types')),
    crate('db', 'types'),
    crate('chat', 'db'),
    crate('mainframe-server', 'db', 'chat'),
  ];
  const changed = (name) => cratesToTest(crates, [`packages/core-rs/crates/${name}/src/lib.rs`]);
  const users = ['a', 'b', 'c', 'chat', 'd', 'db', 'e', 'mainframe-server'];
  assert.deepEqual(changed('db'), { run: ['chat', 'db'], left: ['mainframe-server'] });
  assert.deepEqual(changed('types'), { run: ['types'], left: users });
  assert.deepEqual(changed('mainframe-server'), { run: ['mainframe-server'], left: [] });
  assert.deepEqual(cratesToTest(crates, ['packages/core-rs/Cargo.lock']), { run: [], left: [...users, 'types'] });
});

const outputs = {
  vitest: [
    ' \u001b[41m FAIL \u001b[49m \u001b[33m|dom|\u001b[39m src/a.test.tsx > opens > a menu',
    'src/a.test.tsx > opens > a menu',
  ],
  'vitest on GitHub': ['2026-12-31T03:07:30.3Z  FAIL   node  src/b.test.ts > sends', 'src/b.test.ts > sends'],
  'an error outside a vitest test': [
    'This error originated in "src/c.test.tsx" test file. It doesn\'t mean',
    'src/c.test.tsx',
  ],
  nextest: [
    '        FAIL [   5.027s] (3417/4673) mainframe-computer tests::switch::named',
    'mainframe-computer tests::switch::named',
  ],
  'cargo test': ['test routes::chats::lists ... FAILED', 'routes::chats::lists'],
  'node --test': ['✖ refuses a push (12.5ms)', 'refuses a push'],
};
for (const [runner, [line, name]] of Object.entries(outputs)) {
  test(`finds the failed test in the output of ${runner}`, () => {
    assert.deepEqual(failedTests(`ok\n${line}\n${line}\nmore`), [name]);
  });
}
