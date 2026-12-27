// Starts an isolated daemon (own port, own data, no outbound TCP, your real agent folders unreadable) and talks to it.
import { spawn, execFileSync } from 'node:child_process';
import { realpathSync, openSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
export const HERE = dirname(fileURLToPath(import.meta.url));
if (!process.env.BENCH_DIR) throw new Error('set BENCH_DIR to a working folder outside the repo');
export const PRIV = realpathSync(join(process.env.BENCH_DIR, 'daemon'));
export const PORT = 45300 + Number(process.env.SLOT ?? 0);
export const RUN = join(PRIV, process.env.RUN_DIR ?? 'run');
const real = homedir();
const node = realpathSync(process.execPath);
export const ru = (pid) => JSON.parse(execFileSync(join(PRIV, 'bin/ru'), [String(pid)]));
export const diff = (a, b) => ({
  cpuMs: +(b.cpuMs - a.cpuMs).toFixed(1),
  minstr: +(b.minstr - a.minstr).toFixed(1),
  wakeups: b.wakeups - a.wakeups,
  readMB: +(b.readMB - a.readMB).toFixed(2),
  writeMB: +(b.writeMB - a.writeMB).toFixed(2),
  footprintMB: b.footprintMB,
  peakMB: b.peakMB,
});
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : NaN;
};
export const p95 = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
};
export async function boot(name, { env = {}, wait = true } = {}) {
  const exe = join(PRIV, 'bin', name);
  const fake = join(HERE, 'fake-claude.cjs');
  const profile = `(version 1)(allow default)(deny process-exec)(allow process-exec (literal "${exe}") (literal "/usr/bin/git") (literal "/usr/bin/env") (literal "/bin/ps") (literal "/usr/sbin/lsof") (literal "${fake}") ${(
    process.env.EXTRA_EXEC ?? ''
  )
    .split(':')
    .filter(Boolean)
    .map((p) => `(literal "${p}")`)
    .join(' ')} (literal "${node}") (subpath "/Applications/Xcode.app/Contents/Developer/usr"))
(deny network-outbound (remote tcp))(allow network-outbound (remote tcp "localhost:${PORT}"))
(deny file-read* (subpath "${real}/.claude") (subpath "${real}/.mainframe") (subpath "${real}/.codex"))
(deny file-write*)(allow file-write* (subpath "${RUN}")(literal "/dev/null")(regex #"^/private/var/folders/.*/T/xcrun_db"))`;
  const log = openSync(join(RUN, 'out.log'), 'w');
  const t0 = performance.now();
  const child = spawn('/usr/bin/sandbox-exec', ['-p', profile, exe, '--shell-env-resolved'], {
    cwd: join(RUN, 'project0'),
    stdio: ['ignore', log, log],
    env: {
      HOME: join(RUN, 'home'),
      TMPDIR: join(RUN, 'tmp'),
      PATH: `/usr/bin:/bin:${dirname(node)}`,
      SHELL: '/bin/false',
      MAINFRAME_DATA_DIR: join(RUN, 'instance'),
      DAEMON_PORT: String(PORT),
      ...env,
    },
  });
  let gone = false;
  child.on('exit', () => {
    gone = true;
  });
  const d = {
    pid: child.pid,
    t0,
    ready: 0,
    get: (p) => req('GET', p),
    post: (p, b) => req('POST', p, b),
    put: (p, b) => req('PUT', p, b),
    stop: async () => {
      if (!gone) {
        child.kill('SIGTERM');
        for (let i = 0; i < 150 && !gone; i++) await sleep(100);
        if (!gone) child.kill('SIGKILL');
      }
    },
  };
  process.on('exit', () => {
    if (!gone) child.kill('SIGKILL');
  });
  while (wait) {
    if (gone) throw new Error('daemon exited: ' + readFileSync(join(RUN, 'out.log'), 'utf8').slice(-1500));
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (r.ok) break;
    } catch {
      /* not up */
    }
    await sleep(3);
  }
  d.ready = performance.now() - t0;
  return d;
}
async function req(method, path, body) {
  const t = performance.now();
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body && JSON.stringify(body),
  });
  const first = performance.now() - t;
  const text = await r.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { path, status: r.status, first, ms: performance.now() - t, bytes: text.length, json };
}
export class Acp {
  static async open() {
    const c = new Acp();
    c.ws = new WebSocket(`ws://127.0.0.1:${PORT}/acp/claude`);
    c.ws.binaryType = 'arraybuffer';
    c.id = 0;
    c.waits = new Map();
    c.frames = 0;
    c.bytes = 0;
    c.on = null;
    c.ws.onmessage = (e) => {
      const now = performance.now();
      c.frames++;
      const size = typeof e.data === 'string' ? e.data.length : e.data.byteLength;
      c.bytes += size;
      let m = null;
      if (typeof e.data === 'string') m = JSON.parse(e.data);
      else {
        const id = c.binaryId?.();
        if (id !== undefined) m = { id, result: 'binary' };
      }
      c.on?.(m, size, now);
      if (m && m.id !== undefined && c.waits.has(m.id)) {
        c.waits.get(m.id)(m);
        c.waits.delete(m.id);
      }
    };
    await new Promise((ok, no) => {
      c.ws.onopen = ok;
      c.ws.onerror = no;
    });
    const meta = {
      revisionCursors: true,
      replayResultPreviews: true,
      compressedReplay: true,
      windowedHistory: true,
      lazyToolImages: true,
      heartbeat: true,
      queuedPrompts: true,
      retryMarkers: true,
      resync: true,
      transcriptCleared: true,
      turnRows: true,
    };
    c.init = await c.call('initialize', {
      protocolVersion: 2,
      info: { name: 'bench', version: '1' },
      capabilities: { elicitation: { form: {} }, _meta: { '_mainframe.dev': meta } },
    });
    return c;
  }
  call(method, params) {
    const id = ++this.id;
    const p = new Promise((r) => this.waits.set(id, r));
    this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    return p;
  }
  detach(chat) {
    this.ws.send(
      JSON.stringify({ jsonrpc: '2.0', method: '_mainframe.dev/session_detach', params: { sessionId: chat } }),
    );
  }
  async resume(chat, cwd, replay = true, back = null) {
    let first = 0,
      frames = 0,
      bytes = 0;
    const t = performance.now();
    this.on = (m, size, now) => {
      first ||= now - t;
      frames++;
      bytes += size;
    };
    const r = await this.call('session/resume', {
      sessionId: chat,
      cwd,
      ...(replay && {
        replayFrom: back ? { type: '_mainframe.dev/revision', ...back.cursor } : { type: 'start' },
        _meta: {
          '_mainframe.dev': { window: back ? { floorItemId: back.history.floorItemId, turns: 10 } : { turns: 10 } },
        },
      }),
    });
    const ms = performance.now() - t;
    this.on = null;
    return { first, ms, frames, bytes, reply: r };
  }
  close() {
    this.ws.close();
  }
}
export const cwd = (i) => join(RUN, `project${i % 6}`);
