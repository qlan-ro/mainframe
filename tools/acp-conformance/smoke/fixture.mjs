// What a disposable run root holds before the daemon starts, and the project
// registration it needs once the daemon is up. Fixture setup may use
// Mainframe's REST API; the ACP client in `scenarios/` never does.

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MARKER } from './guard.mjs';
import { groupRecording } from './recordings.mjs';

export const RECORDING_KEY = 'acp-conformance';
export const PROVIDER_STUBS = ['claude', 'codex', 'agy', 'grok', 'cloudflared'];
export const STUB_LOG = 'provider-stub-calls.log';
export { recording, REPLY_TEXT } from './recordings.mjs';
const SESSION_RECORDINGS = 200;

/**
 * The daemon prepends `$HOME/.local/bin` to its spawn PATH ahead of
 * `/opt/homebrew/bin`, so these stubs shadow every provider CLI it might
 * start for quota or version probes. Each call is logged and refused.
 */
function writeProviderStubs(root, binDir) {
  const log = join(root, STUB_LOG);
  for (const name of PROVIDER_STUBS) {
    const path = join(binDir, name);
    writeFileSync(path, `#!/bin/sh\necho "${name} $*" >> '${log}'\nexit 127\n`);
    chmodSync(path, 0o755);
  }
}

/** Creates the directories, the fixture group's recordings, the stubs and the marker of a fresh run root. */
export function layout(root, port, turnMs, group = 'standard') {
  const home = join(root, 'home');
  const dirs = {
    home,
    stubBin: join(home, '.local', 'bin'),
    data: join(root, 'data'),
    recordings: join(root, 'recordings'),
    cwd: join(root, 'workspace', 'primary'),
    otherCwd: join(root, 'workspace', 'other'),
    unregisteredCwd: join(root, 'workspace', 'unregistered'),
  };
  Object.values(dirs).forEach((dir) => mkdirSync(dir, { recursive: true }));
  writeFileSync(join(dirs.cwd, 'fixture-notes.md'), '# Fixture notes\n\nThree fictional widgets.\n');
  writeProviderStubs(root, dirs.stubBin);
  for (let i = 0; i < SESSION_RECORDINGS; i += 1)
    writeFileSync(join(dirs.recordings, `${RECORDING_KEY}.${i}.ndjson`), groupRecording(group, i, turnMs));
  const marker = { createdBy: 'tools/acp-conformance', port, group };
  writeFileSync(join(root, MARKER), `${JSON.stringify(marker, null, 2)}\n`);
  return dirs;
}

/** Registers each root as a project through the daemon's REST API; any non-2xx answer is fatal. */
export async function registerProjects(httpBase, roots) {
  for (const path of roots) {
    const response = await fetch(`${httpBase}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    });
    const body = await response.json().catch(() => ({}));
    const registered = body.data?.path ?? body.path;
    if (!response.ok || registered !== path) {
      throw new Error(`fixture setup could not register project ${path}: ${response.status} ${JSON.stringify(body)}`);
    }
  }
}
