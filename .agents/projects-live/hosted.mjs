/** The operator's side of project workers: an environment for every workspace and shared bot Cloud knows about. */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CLOUD_URL, daemonEnv, HOSTED_FROM, homeOf, PORTS, prepareHome, requireFree, RUN, TARGET } from './setup.mjs';
import { ready, running, start, stop } from './processes.mjs';

const STATE = path.join(RUN, 'hosted.json');
const label = (id) => Buffer.from(id).toString('hex');
const read = () => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {});

function query(sql) {
  const output = execFileSync('/usr/bin/sqlite3', ['-readonly', '-json', path.join(RUN, 'cloud.db'), sql], {
    encoding: 'utf8',
  });
  return output.trim() ? JSON.parse(output) : [];
}

/** The two inventories from docs/projects/WORKERS.md, for every project at once. */
const workspaces = () =>
  query(`SELECT g.project_id, g.worker_id, g.workspace_id AS id FROM live_worker_grants g`).map((row) => ({
    ...row,
    kind: 'workspace',
    host: label(row.id),
    key: `workspace-${row.id}`,
  }));
const bots = () =>
  query(`SELECT b.project_id, b.worker_id, b.id, b.sandbox_id FROM shared_bots b
         JOIN project_workers w ON w.id = b.worker_id WHERE w.retired_at IS NULL`).map((row) => ({
    ...row,
    kind: 'bot',
    host: `bot-${label(row.id)}`,
    key: `bot-${row.sandbox_id}`,
  }));

const daemon = (key, port, extra) =>
  start(key, path.join(TARGET, 'mainframe-daemon'), [], { env: { ...daemonEnv(key, port), ...extra } });

/** What the daemon and its gateway share: a private folder with the gateway key and the daemon's socket. */
function gatewayLink(key) {
  const folder = path.join(RUN, key, 'run');
  mkdirSync(folder, { recursive: true });
  chmodSync(folder, 0o700);
  const file = path.join(folder, 'gateway.key');
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
  return { MAINFRAME_GATEWAY_KEY_FILE: file, MAINFRAME_GATEWAY_SOCKET: path.join(folder, 'daemon.sock') };
}

async function startWorkspace({ key, project_id, worker_id, id }, port) {
  const shared = {
    MAINFRAME_WORKER_PROJECT_ID: project_id,
    MAINFRAME_WORKER_ID: worker_id,
    MAINFRAME_WORKSPACE_ID: id,
    ...gatewayLink(key),
  };
  daemon(key, port, { ...shared, MAINFRAME_QUEUE_CLOUD_URL: `http://127.0.0.1:${PORTS.queue}` });
  await ready(key, `http://127.0.0.1:${port}/health`);
  const gateway = {
    ...shared,
    PATH: '/usr/bin:/bin',
    HOME: homeOf(key),
    MAINFRAME_CLOUD_URL: CLOUD_URL,
    MAINFRAME_GATEWAY_PORT: String(port + 1),
  };
  start(`${key}-gateway`, path.join(TARGET, 'mainframe-worker-gateway'), [], { env: gateway });
  await ready(`${key}-gateway`, `http://127.0.0.1:${port + 1}/health`);
}

/** The bot's own project has to exist before the daemon can be told about it, hence the restart. */
async function localProject(key, port) {
  daemon(key, port, {});
  await ready(key, `http://127.0.0.1:${port}/health`);
  const created = await fetch(`http://127.0.0.1:${port}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: path.join(homeOf(key), 'Projects/storefront') }),
  });
  if (!created.ok) throw new Error(`${key} could not create its project: ${await created.text()}`);
  await stop([key]);
  return (await created.json()).data.id;
}

async function startBot(entry, port, known) {
  const { key, project_id, worker_id, id } = entry;
  const projectId = known.projectId ?? (await localProject(key, port));
  daemon(key, port, {
    MAINFRAME_SHARED_BOT_ID: id,
    MAINFRAME_WORKER_ID: worker_id,
    MAINFRAME_WORKER_PROJECT_ID: project_id,
    MAINFRAME_SHARED_PROJECT_ID: projectId,
    MAINFRAME_CLOUD_URL: CLOUD_URL,
  });
  await ready(key, `http://127.0.0.1:${port}/health`);
  return { projectId };
}

/** Starts what is missing. A revoked grant keeps its environment, as in production. */
export async function sync() {
  const state = read();
  const routes = {};
  for (const entry of [...workspaces(), ...bots()]) {
    const port = state[entry.key]?.port ?? HOSTED_FROM + 2 * Object.keys(state).length;
    state[entry.key] ??= { port };
    prepareHome(entry.key, 'Project worker');
    if (!running(entry.key)) {
      await stop([`${entry.key}-gateway`]);
      await requireFree([port, port + 1]);
      if (entry.kind === 'workspace') await startWorkspace(entry, port);
      else Object.assign(state[entry.key], await startBot(entry, port, state[entry.key]));
      console.log(`${entry.key} on ${port}`);
    }
    routes[entry.host] = entry.kind === 'workspace' ? port + 1 : port;
  }
  writeFileSync(STATE, JSON.stringify(state, null, 2));
  writeFileSync(path.join(RUN, 'routes.json'), JSON.stringify(routes, null, 2));
}
