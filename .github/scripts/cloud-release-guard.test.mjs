import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./cloud-release-guard.sh', import.meta.url));
const workflow = (name) => readFileSync(new URL(`../workflows/${name}`, import.meta.url), 'utf8');
const addresses = [
  'VITE_MAINFRAME_CLOUD_URL',
  'VITE_MAINFRAME_WORKER_DOMAIN',
  'EXPO_PUBLIC_MAINFRAME_CLOUD_URL',
  'EXPO_PUBLIC_MAINFRAME_WORKER_DOMAIN',
];

// An unset repository variable reaches the script as an empty string.
function guard(variables = {}) {
  const unset = Object.fromEntries([...addresses, 'MAINFRAME_CLOUD_RELEASE_READY'].map((name) => [name, '']));
  return spawnSync('bash', [script], {
    env: { PATH: process.env.PATH, ...unset, ...variables },
    encoding: 'utf8',
  });
}

test('a release without Cloud addresses passes', () => {
  assert.equal(guard().status, 0);
});

for (const name of addresses) {
  test(`${name} needs the release variable`, () => {
    const address = { [name]: 'test-server.example' };
    for (const ready of ['', 'false', 'TRUE', '1']) {
      const { status, stdout } = guard({ ...address, MAINFRAME_CLOUD_RELEASE_READY: ready });
      assert.equal(status, 1, ready);
      assert.match(stdout, /^::error::/);
      assert.ok(stdout.includes(name));
      assert.ok(stdout.includes('MAINFRAME_CLOUD_RELEASE_READY'));
      assert.ok(!stdout.includes('test-server.example'));
    }
    assert.equal(guard({ ...address, MAINFRAME_CLOUD_RELEASE_READY: 'true' }).status, 0);
  });
}

test('the guard reads every variable it checks', () => {
  for (const name of [...addresses, 'MAINFRAME_CLOUD_RELEASE_READY']) {
    assert.ok(workflow('cloud-release-guard.yml').includes(`${name}: \${{ vars.${name} }}`), name);
  }
});

for (const [file, jobs] of [
  ['release.yml', ['create-release', 'build-daemon', 'checks']],
  ['mobile-release.yml', ['build']],
]) {
  test(`${file} starts nothing before the guard passes`, () => {
    const text = workflow(file);
    assert.match(
      text,
      /^  cloud-release-guard:\n(?:    .+\n)*    uses: \.\/\.github\/workflows\/cloud-release-guard\.yml$/m,
    );
    for (const job of jobs) {
      assert.match(text, new RegExp(`^  ${job}:\\n    needs: cloud-release-guard$`, 'm'), job);
    }
  });
}
