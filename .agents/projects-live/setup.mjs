/** Who takes part, where their files live and which ports they use. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';

export const REPO = path.resolve(import.meta.dirname, '../..');
export const TARGET = path.join(REPO, 'packages/core-rs/target/debug');
const base = Number(process.env.MF_LIVE_PORT ?? 33400);
const wanted = process.env.MF_LIVE_DIR ?? '/tmp/mainframe-projects-live';
mkdirSync(wanted, { recursive: true });
export const RUN = realpathSync(wanted);

export const PORTS = { cloud: base, queue: base + 1, github: base + 2, tls: base + 3 };
export const WORKER_DOMAIN = 'workers.test';
/** What every clone has as its `origin`. */
export const GIT_URL = `https://localhost:${PORTS.tls}/git/storefront.git`;
export const CLOUD_URL = `http://127.0.0.1:${PORTS.cloud}`;

export const PEOPLE = [
  { key: 'olivia', name: 'Olivia Hart', githubId: 1001, login: 'olivia', ui: base + 10, browser: base + 12 },
  { key: 'james', name: 'James Reed', githubId: 1002, login: 'james', ui: base + 11, browser: base + 13 },
];
/** Each is one daemon with a HOME of its own. `studio` is James's second personal worker. */
export const MACS = [
  { key: 'olivia-mac', person: 'olivia', port: base + 20 },
  { key: 'james-mac', person: 'james', port: base + 21 },
  { key: 'james-studio', person: 'james', port: base + 22 },
];
/** Project workspaces and shared bots take a pair of ports each from here on. */
export const HOSTED_FROM = base + 40;

export const LOGS = path.join(RUN, 'logs');
export const BIN = path.join(RUN, 'bin');
export const RECORDINGS = path.join(RUN, 'recordings');
export const homeOf = (key) => path.join(RUN, key, 'home');
export const dataOf = (key) => path.join(RUN, key, 'data');

/** The real CLIs. A daemon that looks for one finds a script that refuses to run and leaves a note. */
const BLOCKED = ['claude', 'codex', 'gemini', 'agy', 'grok', 'opencode', 'cliproxyapi', 'cloudflared', 'gh', 'ssh'];

function blockRealTools() {
  mkdirSync(BIN, { recursive: true });
  for (const name of BLOCKED) {
    const script = `#!/bin/sh\necho "${name} $*" >> '${path.join(RUN, 'blocked.log')}'\nexit 127\n`;
    writeFileSync(path.join(BIN, name), script, { mode: 0o755 });
  }
}

const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, { cwd, stdio: 'pipe', env: gitEnv(homeOf('seed')) });
export const gitEnv = (home) => ({ HOME: home, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1' });

/** The mock agent and no way to the real ones: its own PATH, HOME and data directory. */
export function daemonEnv(key, port) {
  return {
    HOME: homeOf(key),
    USER: 'you',
    LOGNAME: 'you',
    SHELL: '/bin/sh',
    TMPDIR: path.join(RUN, key, 'tmp'),
    LANG: 'en_US.UTF-8',
    PATH: `${BIN}:/usr/bin:/bin:/usr/sbin:/sbin`,
    MAINFRAME_PROVIDER_BIN_DIRS: BIN,
    GIT_CONFIG_NOSYSTEM: '1',
    LOG_LEVEL: 'debug',
    DAEMON_PORT: String(port),
    MAINFRAME_DATA_DIR: dataOf(key),
    MAINFRAME_DEV_ORIGINS: PEOPLE.map(({ ui }) => `http://localhost:${ui}`).join(','),
    MAINFRAME_BRANCH_CLOUD_URL: CLOUD_URL,
    E2E_MODE: 'mock',
    E2E_RECORDINGS_DIR: RECORDINGS,
    E2E_RECORDING_KEY: 'reply',
    E2E_MOCK_SWITCH: '1',
    E2E_RECORDING_KEY_MOCK_CLI_B: 'actions',
    E2E_MOCK_FORK: '1',
    // A scripted turn may wait for minutes. The mock's own limit is 120 ms.
    E2E_MOCK_MAX_DELAY_MS: '600000',
  };
}

/** A HOME with a Git identity and a clone of the sample project. */
export function prepareHome(key, name) {
  const home = homeOf(key);
  if (existsSync(home)) return;
  for (const dir of [path.join(home, 'Projects'), dataOf(key), path.join(RUN, key, 'tmp')])
    mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(home, '.gitconfig'),
    `[user]\n\tname = ${name}\n\temail = ${key}@example.test\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n[http "https://localhost:${PORTS.tls}/"]\n\tsslVerify = false\n`,
  );
  const clone = path.join(home, 'Projects/storefront');
  git(home, 'clone', '-q', path.join(RUN, 'origin/storefront.git'), clone);
  git(clone, 'remote', 'set-url', 'origin', GIT_URL);
}

const SAMPLE = {
  'README.md': '# Storefront\n\nThe customer-facing shop.\n',
  'src/index.ts': "export const greeting = 'hello';\n",
  'src/cart.ts': 'export const total = (prices: number[]) => prices.reduce((sum, price) => sum + price, 0);\n',
};

export function prepareShared() {
  mkdirSync(LOGS, { recursive: true });
  blockRealTools();
  const origin = path.join(RUN, 'origin/storefront.git');
  if (existsSync(origin)) return;
  const seed = path.join(homeOf('seed'), 'storefront');
  for (const [file, text] of Object.entries(SAMPLE)) {
    mkdirSync(path.dirname(path.join(seed, file)), { recursive: true });
    writeFileSync(path.join(seed, file), text);
  }
  git(seed, 'init', '-q', '-b', 'main');
  git(seed, 'add', '-A');
  git(
    seed,
    '-c',
    'user.name=Storefront',
    '-c',
    'user.email=seed@example.test',
    'commit',
    '-qm',
    'Start the storefront',
  );
  git(seed, 'clone', '-q', '--bare', seed, origin);
}

/** Throws unless every port is free, so a run never talks to somebody else's daemon. */
export async function requireFree(ports) {
  for (const port of ports) {
    if (port === 31415 || port < 1025 || port > 65535) throw new Error(`Port ${port} is not for test runs.`);
    await new Promise((resolve, reject) => {
      const probe = createServer();
      probe.once('error', () => reject(new Error(`Port ${port} is taken. Set MF_LIVE_PORT to another range.`)));
      probe.listen(port, '127.0.0.1', () => probe.close(resolve));
    });
  }
}
