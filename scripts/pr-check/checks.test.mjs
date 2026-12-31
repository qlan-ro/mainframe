import assert from 'node:assert/strict';
import test from 'node:test';

import { closestTests, cratesToTest } from './affected.mjs';
import { plan } from './checks.mjs';
import { failedTests } from './failures.mjs';

const ALWAYS = ['changeset', 'lockfile', 'prettier', 'workflow-tests', 'design-tests', 'eslint'];
const MOBILE = [
  'mobile-contract',
  'build-types',
  'ui-types',
  'client-core-types',
  'mobile-types',
  'types-tests',
  'client-core-tests',
  'mobile-tests',
];
const DAEMON = [
  'cargo-fmt',
  'cargo-gate',
  'changelog-watch',
  'changelog-surface',
  'acp-schema',
  'cargo-clippy',
  'cargo-tests',
];
const plans = {
  'docs/guide.md': [],
  '.github/workflows/pr.yml': [],
  'packages/mobile/App.tsx': MOBILE,
  'packages/ui/src/App.tsx': [...MOBILE.slice(0, -1), 'ui-tests', 'e2e-tools'],
  'packages/core-rs/crates/mainframe-db/src/lib.rs': DAEMON,
  'packages/app-tauri/src-tauri/src/main.rs': ['shell-check', 'build-types', 'ui-tests'],
};
for (const [path, expected] of Object.entries(plans)) {
  test(`checks for ${path}`, () => {
    const found = plan([path]).stages.flatMap(({ checks }) => checks.map(({ id }) => id));
    assert.deepEqual(found.sort(), [...ALWAYS, ...expected].sort());
  });
}

test('names what only GitHub runs', () => {
  assert.deepEqual(plan(['docs/guide.md']).onGitHub, []);
  assert.match(plan(['packages/core-rs/Cargo.toml']).onGitHub.join(), /complete daemon suite/);
  assert.match(plan(['.github/workflows/pr.yml']).onGitHub.join(), /changed workflows/);
});

test('keeps the affected tests closest to the change', () => {
  const tests = [
    'packages/ui/src/a/x.test.ts',
    'packages/ui/src/b/y.test.ts',
    'packages/ui/src/__tests__/token-audit.test.ts',
  ];
  assert.deepEqual(closestTests(tests, ['packages/ui/src/b/y.ts'], 3), tests);
  assert.deepEqual(closestTests(tests, ['packages/ui/src/b/y.ts'], 2), [tests[2], tests[1]]);
  assert.deepEqual(closestTests(tests, ['pnpm-lock.yaml'], 2), [tests[2]]);
});

test('tests a changed crate and its few direct users, but not the crates that use everything', () => {
  const crate = (name, ...dependencies) => ({ name, dir: `packages/core-rs/crates/${name}`, dependencies });
  const crates = [
    crate('types'),
    ...['a', 'b', 'c', 'd', 'e'].map((name) => crate(name, 'types')),
    crate('db', 'types'),
    crate('chat', 'db'),
    crate('mainframe-server', 'db', 'chat'),
  ];
  const changed = (name) => cratesToTest(crates, [`packages/core-rs/crates/${name}/src/lib.rs`]);
  assert.deepEqual(changed('db'), ['chat', 'db']);
  assert.deepEqual(changed('types'), ['types']);
  assert.deepEqual(changed('mainframe-server'), ['mainframe-server']);
  assert.deepEqual(cratesToTest(crates, ['packages/core-rs/Cargo.lock']), []);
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
