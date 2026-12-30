// Opening chats: cold after boot, second time, and back. usage: node open.mjs <binary> [rounds]
import { boot, ru, diff, median, p95, sleep, Acp, cwd } from './lib.mjs';
const [bin = 'before', rounds = '5'] = process.argv.slice(2);
const all = {};
const add = (k, v) => (all[k] ??= []).push(v);
let shown = false;
async function step(d, k, f) {
  const a = ru(d.pid);
  const r = await f();
  await sleep(400);
  const u = diff(a, ru(d.pid));
  add(k + ' | ms', r.ms);
  add(k + ' | first', r.first ?? r.ms);
  add(k + ' | KB', (r.bytes ?? 0) / 1024);
  add(k + ' | Minstr', u.minstr);
  add(k + ' | cpu', u.cpuMs);
  return r;
}
for (let b = 0; b < Number(rounds); b++) {
  const d = await boot(bin);
  await sleep(1000);
  const acp = await Acp.open();
  for (const i of [0, 1, 2]) {
    await step(d, `c${i} http resume cold`, () =>
      d.post(`/api/chats/c${i}/resume?waitFor=transcript&initialWindow=true`),
    );
    const r = await step(d, `c${i} acp resume first`, () => acp.resume(`c${i}`, cwd(i)));
    if (!shown) {
      shown = true;
      console.log(JSON.stringify(r.reply).slice(0, 600));
    }
  }
  for (const i of [0, 1]) {
    await step(d, `c${i} http resume warm`, () =>
      d.post(`/api/chats/c${i}/resume?waitFor=transcript&initialWindow=true`),
    );
    await step(d, `c${i} acp resume again`, () => acp.resume(`c${i}`, cwd(i)));
    await step(d, `c${i} acp state only`, () => acp.resume(`c${i}`, cwd(i), false));
  }
  console.log('process', JSON.stringify(ru(d.pid)));
  acp.close();
  await d.stop();
}
for (const [k, v] of Object.entries(all))
  console.log(k.padEnd(40), median(v).toFixed(1).padStart(9), p95(v).toFixed(1).padStart(9));
process.exit(0);
