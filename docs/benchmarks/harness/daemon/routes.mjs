// Boot, then the requests the page sends on start and on a switch. usage: node routes.mjs <binary> [boots]
import { boot, ru, diff, median, p95, sleep, Acp, cwd } from './lib.mjs';
const [bin = 'before', boots = '6'] = process.argv.slice(2);
const START = [
  '/api/projects',
  '/api/chats?recent=100&keep=c0',
  '/api/adapters',
  '/api/quota',
  '/api/automation-interactions',
  '/api/ports',
  '/api/cli-status',
  '/api/settings/providers',
  '/api/settings/general',
  '/api/bots',
  '/api/tags',
  '/api/computer',
  '/api/projects/mainframe-no-project/bots',
];
const SWITCH = (c) => [
  `/api/chats/${c}`,
  `/api/chats/${c}/background-tasks`,
  `/api/chats/${c}/move`,
  `/api/chats/${c}/workflow-runs`,
  `/api/chats/${c}/bookmarks`,
  `/api/chats/${c}/tags`,
  `/api/adapters/claude/effective-model?chatId=${c}`,
  `/api/projects/p0/commands`,
  `/api/projects/p0/agents`,
  `/api/projects/p0/skills`,
  `/api/chats/${c}/git/status`,
  `/api/projects/p0/git/status`,
  `/api/chats/${c}/context`,
];
const all = {};
const add = (k, v) => (all[k] ??= []).push(v);
const status = {};
for (let b = 0; b < Number(boots); b++) {
  const d = await boot(bin);
  add('ready', d.ready);
  add('boot cpu', ru(d.pid).cpuMs);
  const t = performance.now();
  const rs = await Promise.all(START.map((p) => d.get(p)));
  add('start set together', performance.now() - t);
  for (const r of rs) {
    add('start ' + r.path, r.ms);
    status['start ' + r.path] = [r.status, r.bytes];
  }
  add('boot+set cpu', ru(d.pid).cpuMs);
  if (b === Number(boots) - 1) {
    await sleep(1500);
    for (const p of [...START, ...SWITCH('c0')]) {
      const a = ru(d.pid);
      const n = 12;
      const ms = [];
      let r;
      for (let i = 0; i < n; i++) {
        r = await d.get(p);
        ms.push(r.ms);
      }
      const u = diff(a, ru(d.pid));
      console.log(
        'warm',
        p.padEnd(50),
        String(r.status).padEnd(4),
        String(r.bytes).padStart(7),
        'B',
        median(ms).toFixed(1).padStart(7),
        'ms',
        (u.minstr / n).toFixed(1).padStart(7),
        'Minstr',
      );
    }
    console.log('process', JSON.stringify(ru(d.pid)));
  }
  await d.stop();
}
for (const [k, v] of Object.entries(all))
  console.log(k.padEnd(48), median(v).toFixed(1).padStart(8), p95(v).toFixed(1).padStart(8), status[k] ?? '');
process.exit(0);
