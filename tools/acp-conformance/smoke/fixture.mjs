// What a disposable run root holds before the daemon starts, and the project
// registration it needs once the daemon is up. Fixture setup may use
// Mainframe's REST API; the ACP client in `scenarios/` never does.

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MARKER } from './guard.mjs';

export const RECORDING_KEY = 'acp-conformance';
export const REPLY_TEXT = 'ACP conformance fixture reply.';
export const PROVIDER_STUBS = ['claude', 'codex', 'agy', 'cloudflared'];
export const STUB_LOG = 'provider-stub-calls.log';
const TURNS_PER_SESSION = 6;
const SESSION_RECORDINGS = 200;

/** One replayed session: N turns, each answering the next prompt after `turnMs`. */
export function recording(turnMs) {
  const lines = [{ dir: 'out', method: 'onInit', args: ['acp-conformance-session'], delayMs: 0 }];
  const usage = { input_tokens: 8, output_tokens: 6 };
  for (let turn = 0, at = 0; turn < TURNS_PER_SESSION; turn += 1, at += turnMs + 200) {
    lines.push({ dir: 'in', method: 'sendMessage', args: ['ACP conformance prompt'], delayMs: at });
    lines.push({
      dir: 'out',
      method: 'onMessage',
      args: [[{ type: 'text', text: REPLY_TEXT }], { model: 'claude-haiku-4-5-20251001', usage }],
      delayMs: at + turnMs,
    });
    const result = { total_cost_usd: 0, usage, subtype: 'success', is_error: false };
    lines.push({ dir: 'out', method: 'onResult', args: [result], delayMs: at + turnMs + 100 });
  }
  return `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`;
}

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

/** Creates the directories, recordings, stubs and marker of a fresh run root. */
export function layout(root, port, turnMs) {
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
  const body = recording(turnMs);
  for (let i = 0; i < SESSION_RECORDINGS; i += 1)
    writeFileSync(join(dirs.recordings, `${RECORDING_KEY}.${i}.ndjson`), body);
  writeFileSync(join(root, MARKER), `${JSON.stringify({ createdBy: 'tools/acp-conformance', port }, null, 2)}\n`);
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
