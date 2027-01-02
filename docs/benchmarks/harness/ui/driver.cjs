// One WKWebView session of the session-open benchmark.
// BENCH_MODE=cold|warm|first-switch|reload|loop|mem
// Timing lives in inpage.js. This file only sequences actions and stores what the page reports.
const os = require('os');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const env = process.env;
const mode = env.BENCH_MODE;
const label = env.BENCH_CASE || mode;
const chat = env.BENCH_CHAT;
const count = Number(env.BENCH_COUNT || 1);
const root = path.resolve(env.BENCH_UI);
// Which transcript list the page uses: set before inpage.js runs, which stores it as the app does.
const listMode = env.BENCH_LIST === 'plain' ? 'plain' : 'virtual';
const prelude =
  'window.__benchList = ' +
  JSON.stringify(listMode) +
  ';\nwindow.__benchScope = ' +
  JSON.stringify(env.BENCH_SCOPE || '') +
  ';\nwindow.__benchPress = ' +
  (env.BENCH_PRESS === '1') +
  ';\n';
const inpageSource = prelude + fs.readFileSync(path.join(__dirname, 'inpage.js'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = http.createServer((req, res) => {
  const local = `http://127.0.0.1:${env.BENCH_PORT} http://localhost:${env.BENCH_PORT}`;
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; connect-src 'self' " +
      local +
      ` ws://127.0.0.1:${env.BENCH_PORT} ws://localhost:${env.BENCH_PORT};` +
      " img-src 'self' data: blob: " +
      local +
      "; media-src 'self' data: blob: " +
      local +
      "; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'",
  );
  const rel = new URL(req.url, 'http://localhost').pathname;
  res.setHeader('Cache-Control', rel.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'no-cache');
  const file = path.join(root, rel === '/' ? 'index.html' : rel);
  if (!file.startsWith(root + '/') || !fs.existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader(
    'Content-Type',
    file.endsWith('.js')
      ? 'text/javascript'
      : file.endsWith('.css')
        ? 'text/css'
        : file.endsWith('html')
          ? 'text/html'
          : 'application/octet-stream',
  );
  fs.createReadStream(file).pipe(res);
});

function mailbox() {
  const queue = [];
  let wake = null;
  return {
    push(message) {
      queue.push(message);
      wake?.();
    },
    async next(name, timeout = 90000) {
      const deadline = Date.now() + timeout;
      for (;;) {
        const at = queue.findIndex((m) => m.name === name && m.failure !== 'cancelled');
        if (at >= 0) return queue.splice(0, at + 1).at(-1);
        const left = deadline - Date.now();
        if (left <= 0) throw new Error('no ' + name + ' result');
        await new Promise((r) => {
          wake = r;
          setTimeout(r, Math.min(left, 1000));
        });
        wake = null;
      }
    },
    drain() {
      return queue.splice(0);
    },
  };
}

async function webkitEngine() {
  // wkbench reads its user script from a file: write prelude + inpage.js to a per-trial scratch file
  const scriptFile = path.join(os.tmpdir(), 'bench-inpage-' + process.pid + '.js');
  fs.writeFileSync(scriptFile, inpageSource);
  const child = spawn(env.BENCH_WK, [scriptFile], { stdio: ['pipe', 'pipe', 'inherit'] });
  child.on('exit', () => fs.rmSync(scriptFile, { force: true }));
  const box = mailbox();
  const acks = new Map();
  let ready;
  const started = new Promise((r) => (ready = r));
  let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    for (let at; (at = buffer.indexOf('\n')) >= 0;) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        continue;
      }
      if (o.ready) ready(o);
      else if (o.msg) box.push(JSON.parse(o.msg));
      else if (o.ack !== undefined) acks.get(o.ack)?.(o);
    }
  });
  const send = (o) => child.stdin.write(JSON.stringify(o) + '\n');
  const info = await started;
  let id = 0;
  return {
    box,
    info,
    goto: async (url) => send({ cmd: 'load', url }),
    reload: async () => send({ cmd: 'reload' }),
    eval: (js) =>
      new Promise((resolve, reject) => {
        const n = ++id;
        acks.set(n, (o) => (o.error ? reject(new Error(o.error)) : resolve(o.value)));
        send({ cmd: 'eval', id: n, js: typeof js === 'string' ? js : '(' + js + ')()' });
      }),
    close: async () => {
      send({ cmd: 'quit' });
      await new Promise((r) => child.on('exit', r));
    },
  };
}

(async () => {
  await new Promise((r) => server.listen(Number(env.BENCH_PORT) + 1000, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port;
  const E = await webkitEngine();
  const out = (kind, i, r, node) =>
    fs.appendFileSync(
      env.BENCH_DATA,
      JSON.stringify({
        list: listMode,
        case: kind,
        i,
        trial: env.BENCH_TRIAL,
        at: Date.now(),
        load: os.loadavg(),
        r,
        node,
      }) + '\n',
    );
  const click = (id) => E.eval("window.__bench.clickChat('" + id + "')");
  // The project's chats start folded in today's sidebar. Open the group, untimed, so both rows can be clicked.
  const expand = async () => {
    for (let n = 0; n < 40; n++) {
      const rows = await E.eval(
        `(() => { const f = document.querySelector('[data-testid^="project-fold-"][aria-expanded="false"]'); if (f) f.click(); return ['bench-small', '${chat}'].filter((id) => document.querySelector('[data-chat-id="' + id + '"]')).length; })()`,
      );
      if (rows === 2) return sleep(500);
      await sleep(250);
    }
    throw new Error('chat rows never appeared');
  };
  try {
    if (mode === 'cold') {
      await E.goto(url);
      out(label, 0, await E.box.next('nav'));
      await sleep(1500);
    } else if (mode === 'first-switch') {
      await E.goto(url);
      await sleep(2500);
      await expand();
      const already = await E.eval("String(document.querySelector('[data-message-id]') !== null)");
      await E.eval('window.__bench.watchers.forEach((stop) => stop()), 1');
      await click(chat);
      const r = await E.box.next('click');
      r.info.targetWasOpen = already;
      out(label, 0, r);
      await sleep(500);
    } else if (mode === 'loop') {
      await E.goto(url);
      await E.box.next('nav');
      await sleep(1500);
      await expand();
      const pid = require('child_process')
        .execFileSync('/usr/bin/pgrep', ['-n', '-x', 'com.apple.WebKit.WebContent'])
        .toString()
        .trim();
      const secs = Number(env.BENCH_LOOP || 6);
      const s = spawn(
        env.BENCH_SAMPLE ? '/usr/bin/sample' : '/usr/bin/true',
        [pid, String(secs), '1', '-mayDie', '-file', env.BENCH_SAMPLE || 'x'],
        { stdio: 'ignore' },
      );
      const end = Date.now() + secs * 1000 + 300;
      let n = 0;
      while (Date.now() < end) {
        await click('bench-small');
        out('away', n, await E.box.next('click'));
        await sleep(250);
        await click(chat);
        out('back', n, await E.box.next('click'));
        await sleep(250);
        n++;
      }
      console.log('switches', n);
      await new Promise((r) => (s.exitCode === null ? s.on('exit', r) : r()));
    } else if (mode === 'reload') {
      await E.goto(url);
      await E.box.next('nav');
      await sleep(1200);
      if (env.BENCH_SAMPLE) {
        const pid = require('child_process')
          .execFileSync('/usr/bin/pgrep', ['-n', '-x', 'com.apple.WebKit.WebContent'])
          .toString()
          .trim();
        const s = spawn(
          '/usr/bin/sample',
          [pid, '9', '1', '-mayDie', '-file', env.BENCH_SAMPLE + '-' + path.basename(root)],
          { stdio: 'ignore' },
        );
        const end = Date.now() + 9000;
        let n = 0;
        while (Date.now() < end) {
          await E.reload();
          out('reload', n++, await E.box.next('nav'));
          await sleep(60);
        }
        console.log('reloads', path.basename(root), n);
        await new Promise((r) => (s.exitCode === null ? s.on('exit', r) : r()));
      } else
        for (let i = 0; i < 4; i++) {
          await E.reload();
          out('reload', i, await E.box.next('nav'));
          await sleep(900);
        }
    } else if (mode === 'mem') {
      // MB of the page's own WebContent process: long chat open, then the small chat, then long again, then the small one after two long ones
      await E.goto(url);
      await E.box.next('nav');
      await sleep(1500);
      await expand();
      const pid = require('child_process')
        .execFileSync('/usr/bin/pgrep', ['-n', '-x', 'com.apple.WebKit.WebContent'])
        .toString()
        .trim();
      const mb = async () => {
        await sleep(4000);
        const text = require('child_process').execFileSync('/usr/bin/footprint', ['-f', 'bytes', '-p', pid]).toString();
        return Number(/Footprint: (\d+) B/.exec(text)[1]) / 1048576;
      };
      const t = { long: await mb() };
      await click('bench-small');
      await E.box.next('click');
      t.small = await mb();
      await click(chat);
      await E.box.next('click');
      t.back = await mb();
      // The small chat open with two long ones visited before it.
      await click(env.BENCH_CHAT2);
      await E.box.next('click');
      await click('bench-small');
      await E.box.next('click');
      t.two = await mb();
      out('mem', 0, { t });
    } else if (mode === 'warm') {
      await E.goto(url);
      await E.box.next('nav');
      await sleep(1500);
      await expand();
      for (let i = 0; i < count; i++) {
        await E.reload();
        out('reload', i, await E.box.next('nav'));
        await sleep(700);
        await expand();
        for (let pair = 0; pair < 2; pair++) {
          await click('bench-small');
          out('away', i * 2 + pair, await E.box.next('click'));
          await sleep(500);
          await click(chat);
          out('back', i * 2 + pair, await E.box.next('click'));
          await sleep(500);
        }
        await E.eval('window.__bench.olderPage(), 1');
        out('page', i, await E.box.next('page'));
        await sleep(500);
      }
    }
  } catch (error) {
    out(label, -1, null, { failure: String(error && error.message).slice(0, 200) });
    process.exitCode = 1;
  } finally {
    await E.close().catch(() => {});
    server.close();
  }
})();
