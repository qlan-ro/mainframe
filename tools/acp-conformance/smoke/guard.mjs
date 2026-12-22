// Refuses to run unless the target is an explicitly disposable daemon on
// loopback. There is no override flag: every check fails closed.

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';

export const MARKER = '.acp-conformance-disposable';
export const OPT_IN_ENV = 'ACP_CONFORMANCE_DISPOSABLE';
export const INSTALLED_PORT = 31415;
const LOOPBACK = new Set(['127.0.0.1', '[::1]', 'localhost']);
const TUNNEL_KEYS = ['tunnel', 'tunnelUrl', 'tunnelToken'];
const TUNNEL_ENV = ['TUNNEL', 'TUNNEL_URL', 'TUNNEL_TOKEN'];

/** Directories that belong to real installs and must never be a run root or contain one. */
export function protectedDirs(home = homedir()) {
  return [
    join(home, '.mainframe'),
    join(home, '.mainframe_dev'),
    join(home, '.mainframe_qa'),
    join(home, '.claude'),
    join(home, '.codex'),
    '/Applications',
  ];
}

const inside = (child, parent) => {
  const path = relative(parent, child);
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
};

function checkUrl(url, problems) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    problems.push(`target URL is not a URL: ${url}`);
    return undefined;
  }
  if (parsed.protocol !== 'ws:') problems.push('target URL must use ws:// to a loopback daemon');
  if (!LOOPBACK.has(parsed.hostname)) problems.push(`target host ${parsed.hostname} is not loopback`);
  const port = Number(parsed.port);
  if (!port) problems.push('target URL must name its port explicitly');
  if (port === INSTALLED_PORT) problems.push(`port ${INSTALLED_PORT} belongs to the installed app`);
  return port;
}

function checkMarker(root, port, problems) {
  const markerPath = join(root, MARKER);
  if (!existsSync(markerPath)) return void problems.push(`run root has no ${MARKER} marker: ${root}`);
  let marker;
  try {
    marker = JSON.parse(readFileSync(markerPath, 'utf8'));
  } catch {
    return void problems.push(`${MARKER} is not JSON`);
  }
  if (marker.port !== port) problems.push(`${MARKER} records port ${marker.port}, the target uses ${port}`);
  const config = join(root, 'data', 'config.json');
  if (existsSync(config)) {
    const keys = Object.keys(JSON.parse(readFileSync(config, 'utf8')));
    const tunnel = keys.filter((key) => TUNNEL_KEYS.includes(key));
    if (tunnel.length) problems.push(`data/config.json carries tunnel settings (${tunnel.join(', ')})`);
  }
}

function checkRoot(root, fixtures, home, problems) {
  if (!root || !isAbsolute(root) || !existsSync(root)) {
    problems.push(`run root must be an existing absolute directory, got ${root}`);
    return undefined;
  }
  const real = realpathSync(root);
  for (const dir of protectedDirs(home)) {
    if (inside(real, dir) || inside(dir, real)) problems.push(`run root ${real} overlaps protected ${dir}`);
  }
  for (const dir of fixtures) {
    if (!dir || !existsSync(dir) || !inside(realpathSync(dir), real))
      problems.push(`fixture dir ${dir} is not inside the run root`);
  }
  return real;
}

/**
 * Problems that make the target unsafe to drive; empty means go.
 * `target` is `{ url, root, cwd, otherCwd, unregisteredCwd? }`.
 */
export function disposableProblems(target, { env = process.env, home = homedir() } = {}) {
  const problems = [];
  if (env[OPT_IN_ENV] !== '1') problems.push(`set ${OPT_IN_ENV}=1 to confirm the target is a disposable test daemon`);
  for (const name of TUNNEL_ENV) if (env[name]) problems.push(`${name} is set; a disposable run never uses a tunnel`);
  const port = checkUrl(target.url, problems);
  const fixtures = [target.cwd, target.otherCwd];
  if (target.unregisteredCwd !== undefined) fixtures.push(target.unregisteredCwd);
  const root = checkRoot(target.root, fixtures, home, problems);
  if (root && port) checkMarker(root, port, problems);
  return problems;
}

export function assertDisposable(target, options) {
  const problems = disposableProblems(target, options);
  if (problems.length)
    throw new Error(`refusing to run against a target that is not provably disposable:\n  ${problems.join('\n  ')}`);
}

/** Refuses daemon binaries that belong to an installed app or a real data directory. */
export function assertDisposableBinary(path, home = homedir()) {
  if (!isAbsolute(path) || !existsSync(path))
    throw new Error(`daemon binary must be an existing absolute path: ${path}`);
  const real = realpathSync(path);
  const owner = protectedDirs(home).find((dir) => inside(real, dir));
  if (owner) throw new Error(`refusing installed daemon binary ${real} (inside ${owner}); pass a build output`);
}
