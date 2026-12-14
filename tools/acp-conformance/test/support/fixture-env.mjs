// A disposable root plus a loopback mock agent, laid out exactly like a run
// root from smoke/env.mjs so the guard accepts it.

import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MARKER } from '../../smoke/guard.mjs';
import { removeRoot } from '../../smoke/env.mjs';
import { MockConnection } from './mock-agent.mjs';
import { FLOWS } from './mock-flows.mjs';
import { MockStore, REPLY } from './mock-store.mjs';
import { startWsServer } from './ws-server.mjs';

export const PROFILE = 'mock-cli';

export function makeRoot(port = 0) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'acp-conformance-test-'));
  const cwd = join(root, 'workspace', 'primary');
  const otherCwd = join(root, 'workspace', 'other');
  const unregisteredCwd = join(root, 'workspace', 'unregistered');
  for (const dir of [cwd, otherCwd, unregisteredCwd]) mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, 'data'), { recursive: true });
  const writeMarker = (value) => writeFileSync(join(root, MARKER), JSON.stringify({ createdBy: 'test', port: value }));
  writeMarker(port);
  return { root, cwd, otherCwd, unregisteredCwd, writeMarker };
}

/** A mock agent behind a real WebSocket on loopback, running fixture `group`; `defects` names rules it breaks. */
export async function startMockTarget({ defects = [], turnMs = 150, group = 'standard' } = {}) {
  const broken = new Set(defects);
  const store = new MockStore({ turnMs, flow: FLOWS[group], defects: broken });
  const server = await startWsServer({
    profile: PROFILE,
    onConnection: (conn) => new MockConnection(conn, store, broken),
  });
  const { root, cwd, otherCwd, unregisteredCwd, writeMarker } = makeRoot();
  writeMarker(server.port);
  store.projects.add(cwd);
  store.projects.add(otherCwd);
  const target = {
    url: `ws://127.0.0.1:${server.port}/acp/${PROFILE}`,
    root,
    cwd,
    otherCwd,
    unregisteredCwd,
    expectedReply: REPLY,
    pairing: { httpBase: `http://127.0.0.1:${server.port}` },
  };
  const stop = async () => {
    await server.close();
    removeRoot(root);
  };
  return { target, stop };
}
