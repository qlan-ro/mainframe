#!/usr/bin/env node
/** Two people, their workers and Mainframe Cloud on this machine, all isolated. See README.md. */
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import * as setup from './setup.mjs';
import { sync } from './hosted.mjs';
import { ready, recorded, running, start, stop } from './processes.mjs';
import { play } from './recordings.mjs';

const { CLOUD_URL, MACS, PEOPLE, PORTS, RUN, TARGET } = setup;
const local = (file) => path.join(import.meta.dirname, file);
const nodeEnv = { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: process.env.HOME, TMPDIR: '/tmp' };

function requireBuilt() {
  const missing = ['mainframe-cloud', 'mainframe-daemon', 'mainframe-worker-gateway'].filter(
    (name) => !existsSync(path.join(TARGET, name)),
  );
  if (missing.length) throw new Error(`Build ${missing.join(', ')} first. README.md has the commands.`);
}

function certificate() {
  if (existsSync(path.join(RUN, 'tls.crt'))) return;
  const names = `subjectAltName=DNS:localhost,DNS:github.com,DNS:*.${setup.WORKER_DOMAIN}`;
  const args = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=Mainframe test run'];
  execFileSync('/usr/bin/openssl', [...args, '-addext', names, '-keyout', 'tls.key', '-out', 'tls.crt'], {
    cwd: RUN,
    stdio: 'pipe',
  });
}

const START = {
  front: () => start('front', process.execPath, [local('front.mjs')], { env: { ...nodeEnv, ...ours() } }),
  cloud: () =>
    start('cloud', path.join(TARGET, 'mainframe-cloud'), [], {
      env: {
        PATH: '/usr/bin:/bin',
        MAINFRAME_CLOUD_DATABASE: path.join(RUN, 'cloud.db'),
        MAINFRAME_CLOUD_PORT: String(PORTS.cloud),
        MAINFRAME_CLOUD_QUEUE_PORT: String(PORTS.queue),
        // No trusted proxy: the windows and gateways call this loopback address directly.
        MAINFRAME_CLOUD_PUBLIC_URL: CLOUD_URL,
        MAINFRAME_CLOUD_GITHUB_CLIENT_ID: 'stub',
        MAINFRAME_CLOUD_ORIGINS: PEOPLE.map(({ ui }) => `http://localhost:${ui}`).join(','),
        MAINFRAME_CLOUD_STUB_GITHUB: `http://127.0.0.1:${PORTS.github}`,
      },
    }),
};
const ours = () => ({
  MF_LIVE_DIR: RUN,
  MF_LIVE_PORT: String(PORTS.cloud),
  MF_LIVE_CHROMIUM: process.env.MF_LIVE_CHROMIUM ?? '',
});

for (const { key, person, port } of MACS)
  START[key] = () => {
    setup.prepareHome(key, PEOPLE.find((p) => p.key === person).name);
    start(key, path.join(TARGET, 'mainframe-daemon'), [], { env: setup.daemonEnv(key, port) });
  };
for (const { key, ui } of PEOPLE) {
  const env = {
    ...nodeEnv,
    ...ours(),
    VITE_PORT: String(ui),
    VITE_DAEMON_PORT: String(MACS.find(({ person }) => person === key).port),
    VITE_MAINFRAME_CLOUD_URL: CLOUD_URL,
    VITE_MAINFRAME_WORKER_DOMAIN: setup.WORKER_DOMAIN,
  };
  START[`ui-${key}`] = () => start(`ui-${key}`, process.execPath, [local('ui.mjs'), key], { env });
  START[`browser-${key}`] = () => start(`browser-${key}`, process.execPath, [local('browser.mjs'), key], { env });
}

const HEALTH = {
  front: `http://127.0.0.1:${PORTS.github}/login/device`,
  cloud: `${CLOUD_URL}/healthz`,
  ...Object.fromEntries(MACS.map(({ key, port }) => [key, `http://127.0.0.1:${port}/api/adapters`])),
  ...Object.fromEntries(PEOPLE.map(({ key, ui }) => [`ui-${key}`, `http://localhost:${ui}`])),
  ...Object.fromEntries(
    PEOPLE.map(({ key, browser }) => [`browser-${key}`, `http://127.0.0.1:${browser}/json/version`]),
  ),
};

/** The first load after `clean` waits for Vite to bundle its dependencies. */
async function drawn({ key }) {
  const name = `browser-${key}`;
  while (running(name)) {
    if (existsSync(path.join(RUN, `drawn-${key}`))) return;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`${name} never showed the app. See ${path.join(RUN, 'logs', `${name}.log`)}`);
}

async function bringUp(names) {
  await Promise.all(names.filter((name) => !running(name)).map((name) => START[name]()));
  await Promise.all(names.map((name) => ready(name, HEALTH[name])));
}

async function up() {
  if (recorded().some(({ name }) => running(name))) throw new Error('A run is already up here. `down` it first.');
  requireBuilt();
  const uiPorts = PEOPLE.flatMap(({ ui, browser }) => [ui, browser]);
  await setup.requireFree([...Object.values(PORTS), ...uiPorts, ...MACS.map(({ port }) => port)]);
  setup.prepareShared();
  play();
  certificate();
  try {
    await bringUp(['front', 'cloud', ...MACS.map(({ key }) => key)]);
    await bringUp(PEOPLE.map(({ key }) => `ui-${key}`));
    await bringUp(PEOPLE.map(({ key }) => `browser-${key}`));
    await Promise.all(PEOPLE.map(drawn));
    await sync();
  } catch (error) {
    await stop();
    throw error;
  }
  status();
}

function status() {
  for (const { name, pid } of recorded()) console.log(`${running(name) ? 'up  ' : 'DOWN'} ${name} (pid ${pid})`);
  for (const { name, ui, browser } of PEOPLE)
    console.log(`${name}: http://localhost:${ui}, DevTools on http://127.0.0.1:${browser}`);
  console.log(`Run directory: ${RUN}`);
}

const [verb, ...names] = process.argv.slice(2);
const VERBS = {
  up,
  status,
  sync,
  play: () => play(names[0]),
  start: () => bringUp(names),
  stop: async () => console.log(`Stopped ${(await stop(names)).join(', ')}`),
  down: async () => console.log(`Stopped ${(await stop()).join(', ') || 'nothing'}`),
  clean: async () => {
    await stop();
    rmSync(RUN, { recursive: true, force: true });
  },
};
if (!VERBS[verb]) {
  console.error('usage: run.mjs up | status | sync | start <name…> | stop <name…> | play [script.json] | down | clean');
  process.exit(64);
}
await VERBS[verb]();
