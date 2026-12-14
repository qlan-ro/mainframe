#!/usr/bin/env node
// Stands in for a built mainframe-daemon in the `run` self-test: it records
// the environment the launcher gave it, then serves the mock agent on
// DAEMON_PORT at the profile the launcher expects.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPLY_TEXT } from '../../smoke/fixture.mjs';
import { MARKER } from '../../smoke/guard.mjs';
import { MockConnection } from './mock-agent.mjs';
import { FLOWS } from './mock-flows.mjs';
import { MockStore } from './mock-store.mjs';
import { startWsServer } from './ws-server.mjs';

writeFileSync(join(process.env.MAINFRAME_DATA_DIR, 'seen-env.json'), JSON.stringify(process.env));
const { group } = JSON.parse(readFileSync(join(process.cwd(), MARKER), 'utf8'));
const store = new MockStore({ turnMs: 150, reply: REPLY_TEXT, flow: FLOWS[group] });
const server = await startWsServer({
  profile: 'mock-cli',
  port: Number(process.env.DAEMON_PORT),
  onConnection: (conn) => new MockConnection(conn, store),
  onProject: (path) => {
    store.projects.add(path);
    writeFileSync(join(process.env.MAINFRAME_DATA_DIR, 'projects.json'), JSON.stringify([...store.projects]));
  },
});
process.on('SIGTERM', () => server.close().then(() => process.exit(0)));
