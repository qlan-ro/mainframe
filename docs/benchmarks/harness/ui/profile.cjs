// One leg (the return by default) in Chromium on the profiling bundles: renders and self time per component, plus a CPU profile.
// Prints component and function names, counts and ms only.
// PW=<@playwright/test> BENCH_DIR=... BENCH_CHAT=... BENCH_PORT=... node profile.cjs <arm> <uiDir> [legs], while `pair.py hold` runs.
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const { chromium } = require(process.env.PW);
const [arm, ui, legs] = [process.argv[2], path.resolve(process.argv[3]), +process.argv[4] || 10];
const chat = process.env.BENCH_CHAT,
  small = 'bench-small';
// PROFILE_LEG=away profiles leaving the long chat instead of coming back to it.
const [from, to] = process.env.PROFILE_LEG === 'away' ? [chat, small] : [small, chat];
const hook = () => {
  const R = (window.__rend = { on: false, c: {}, commits: 0, total: 0 });
  const nm = (f) => {
    let t = f.type;
    for (let i = 0; i < 4 && t && typeof t === 'object'; i++)
      t = t.displayName ? { displayName: t.displayName }.displayName : t.render || t.type;
    return typeof t === 'string' ? t : t?.displayName || t?.name || null;
  };
  const PERF = 1;
  const walk = (f, alt) => {
    for (; f; f = f.sibling) {
      const a = f.alternate;
      const did = a === null || f.flags & PERF;
      if (
        typeof f.type !== 'string' &&
        did &&
        f.actualDuration !== undefined &&
        (a === null || a.memoizedProps !== f.memoizedProps || a.memoizedState !== f.memoizedState || f.flags & PERF)
      ) {
        let kids = 0;
        for (let k = f.child; k; k = k.sibling) kids += k.actualDuration || 0;
        const n = nm(f);
        if (n) {
          const e = (R.c[n] ??= { n: 0, mount: 0, self: 0 });
          e.n++;
          if (a === null) e.mount++;
          e.self += Math.max(0, f.actualDuration - kids);
        }
      }
      if (f.child && (a === null || a.child !== f.child)) walk(f.child);
    }
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject() {
      return 1;
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onCommitFiberRoot(_, root) {
      if (!R.on) return;
      R.commits++;
      R.total += root.current.actualDuration || 0;
      walk(root.current.child);
    },
  };
};
(async () => {
  const s = http.createServer((q, r) => {
    const p = new URL(q.url, 'http://x').pathname;
    const f = path.join(ui, p === '/' ? 'index.html' : p);
    if (!f.startsWith(ui) || !fs.existsSync(f)) return r.writeHead(404).end();
    r.setHeader(
      'Content-Type',
      f.endsWith('.js')
        ? 'text/javascript'
        : f.endsWith('.css')
          ? 'text/css'
          : f.endsWith('html')
            ? 'text/html'
            : 'application/octet-stream',
    );
    fs.createReadStream(f).pipe(r);
  });
  await new Promise((r) => s.listen(Number(process.env.BENCH_PORT) + 1000, '127.0.0.1', r));
  const br = await chromium.launch();
  const p = await br.newPage({ viewport: { width: 1280, height: 720 } });
  await p.addInitScript(hook);
  await p.goto('http://127.0.0.1:' + s.address().port);
  await p.waitForSelector('[data-message-id]');
  await p.waitForTimeout(1500);
  const click = (id) =>
    p.evaluate((id) => {
      const r = document.querySelector('[data-chat-id="' + id + '"]');
      (r.querySelector('button') ?? r).click();
    }, id);
  for (let n = 0; n < 20; n++) {
    const k = await p.evaluate(
      (ids) => {
        document.querySelector('[data-testid^="project-fold-"][aria-expanded="false"]')?.click();
        return ids.filter((id) => document.querySelector('[data-chat-id="' + id + '"]')).length;
      },
      [chat, small],
    );
    if (k === 2) break;
    await p.waitForTimeout(250);
  }
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await click(small);
  await p.waitForTimeout(700);
  await click(chat);
  await p.waitForTimeout(900);
  const self = {},
    incl = {};
  let dom;
  for (let i = 0; i < legs; i++) {
    await click(from);
    await p.waitForTimeout(600);
    await p.evaluate(() => {
      __rend.on = true;
    });
    await cdp.send('Profiler.start');
    await click(to);
    await p.waitForTimeout(500);
    const { profile } = await cdp.send('Profiler.stop');
    await p.evaluate(() => {
      __rend.on = false;
    });
    const by = new Map(profile.nodes.map((n) => [n.id, n])),
      par = new Map();
    for (const n of profile.nodes) for (const c of n.children || []) par.set(c, n.id);
    const ms = new Map();
    profile.samples.forEach((id, k) => ms.set(id, (ms.get(id) || 0) + profile.timeDeltas[k] / 1000));
    for (const [id, t] of ms) {
      const n = by.get(id).callFrame.functionName || '(anon)';
      self[n] = (self[n] || 0) + t;
      const seen = new Set();
      for (let x = id; x !== undefined; x = par.get(x)) {
        const m = by.get(x).callFrame.functionName || '(anon)';
        if (!seen.has(m)) {
          seen.add(m);
          incl[m] = (incl[m] || 0) + t;
        }
      }
    }
  }
  const r = await p.evaluate(() => ({
    ...__rend,
    nodes: document.querySelectorAll('*').length,
    sidebar: document.querySelectorAll('[data-slot=sidebar] *').length,
    transcript: document.querySelectorAll('[data-testid=chat-thread-viewport] *').length,
  }));
  fs.writeFileSync(
    path.join(process.env.BENCH_DIR, 'data', 'profile-' + arm + '.json'),
    JSON.stringify({
      arm,
      legs,
      commits: r.commits / legs,
      total: r.total / legs,
      nodes: r.nodes,
      sidebar: r.sidebar,
      transcript: r.transcript,
      comps: Object.fromEntries(
        Object.entries(r.c).map(([k, v]) => [k, { n: v.n / legs, mount: v.mount / legs, self: v.self / legs }]),
      ),
      self: Object.fromEntries(Object.entries(self).map(([k, v]) => [k, v / legs])),
      incl: Object.fromEntries(Object.entries(incl).map(([k, v]) => [k, v / legs])),
    }),
  );
  console.log(
    arm,
    'commits',
    r.commits / legs,
    'react ms',
    (r.total / legs).toFixed(1),
    'nodes',
    r.nodes,
    'sidebar',
    r.sidebar,
    'transcript',
    r.transcript,
    'idle',
    ((self['(idle)'] || 0) / legs).toFixed(0),
  );
  await br.close();
  s.close();
})();
