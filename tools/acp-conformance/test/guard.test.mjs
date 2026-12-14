import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { assertDisposableBinary, disposableProblems } from '../smoke/guard.mjs';
import { makeRoot } from './support/fixture-env.mjs';

const PORT = 43001;
const fixture = makeRoot(PORT);
const fakeHome = mkdtempSync(join(realpathSync(tmpdir()), 'acp-conformance-fake-home-'));
mkdirSync(join(fakeHome, '.mainframe', 'bin'), { recursive: true });
after(() => {
  rmSync(fixture.root, { recursive: true, force: true });
  rmSync(fakeHome, { recursive: true, force: true });
});

const good = {
  url: `ws://127.0.0.1:${PORT}/acp/mock-cli`,
  root: fixture.root,
  cwd: fixture.cwd,
  otherCwd: fixture.otherCwd,
  unregisteredCwd: fixture.unregisteredCwd,
};
const env = { ACP_CONFORMANCE_DISPOSABLE: '1' };
const problems = (target, overrides = {}) =>
  disposableProblems({ ...good, ...target }, { env: { ...env, ...overrides }, home: fakeHome });

describe('disposable target guard', () => {
  test('accepts a marked loopback root with fixtures inside it', () => {
    assert.deepEqual(problems({}), []);
  });

  const refusals = [
    {
      name: 'no explicit opt-in',
      target: {},
      env: { ACP_CONFORMANCE_DISPOSABLE: '' },
      match: /ACP_CONFORMANCE_DISPOSABLE=1/,
    },
    { name: 'a tunnel in the environment', target: {}, env: { TUNNEL_TOKEN: 'x' }, match: /TUNNEL_TOKEN is set/ },
    { name: 'the installed app port', target: { url: 'ws://127.0.0.1:31415/acp/claude' }, match: /installed app/ },
    { name: 'a non-loopback host', target: { url: `ws://192.0.2.1:${PORT}/acp/x` }, match: /not loopback/ },
    { name: 'TLS to anywhere', target: { url: `wss://127.0.0.1:${PORT}/acp/x` }, match: /ws:\/\// },
    { name: 'a port the marker does not record', target: { url: 'ws://127.0.0.1:43002/acp/x' }, match: /records port/ },
    { name: 'a fixture outside the root', target: { cwd: '/' }, match: /not inside the run root/ },
    {
      name: 'an unregistered dir outside the root',
      target: { unregisteredCwd: '/' },
      match: /not inside the run root/,
    },
    {
      name: 'a root inside the real data dir',
      target: { root: join(fakeHome, '.mainframe') },
      match: /overlaps protected/,
    },
    { name: 'a root that contains the real data dir', target: { root: fakeHome }, match: /overlaps protected/ },
    { name: 'a relative root', target: { root: 'relative' }, match: /existing absolute directory/ },
  ];
  for (const { name, target, env: overrides, match } of refusals) {
    test(`refuses ${name}`, () => {
      assert.match(problems(target, overrides).join('\n'), match);
    });
  }

  test('refuses a data dir whose config.json carries tunnel settings', () => {
    const config = join(fixture.root, 'data', 'config.json');
    writeFileSync(config, JSON.stringify({ authSecret: 'fixture', tunnelToken: 'fixture' }));
    try {
      assert.match(problems({}).join('\n'), /tunnel settings \(tunnelToken\)/);
    } finally {
      rmSync(config);
    }
  });

  test('refuses an unmarked root', () => {
    const bare = join(fixture.root, 'bare');
    mkdirSync(join(bare, 'workspace'), { recursive: true });
    const target = { root: bare, cwd: join(bare, 'workspace'), otherCwd: join(bare, 'workspace') };
    assert.match(problems(target).join('\n'), /no \.acp-conformance-disposable marker/);
  });
});

describe('daemon binary guard', () => {
  test('refuses a binary that belongs to an installed data dir', () => {
    const installed = join(fakeHome, '.mainframe', 'bin', 'mainframe');
    writeFileSync(installed, '');
    assert.throws(() => assertDisposableBinary(installed, fakeHome), /refusing installed daemon binary/);
  });

  test('refuses a missing or relative path', () => {
    assert.throws(() => assertDisposableBinary('mainframe-daemon', fakeHome), /existing absolute path/);
  });
});
