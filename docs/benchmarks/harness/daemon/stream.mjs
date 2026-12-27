// A streaming agent. usage: node stream.mjs <bin> <chat> <deltas> <perSecond> <tools> <clients> [others=10] [sampleFile]
import { boot, ru, diff, sleep, Acp, cwd, PORT, median, p95 } from './lib.mjs';
import { spawn } from 'node:child_process';
const [bin, chat, deltas, rate, tools, clients, others = '0', every = '0', file] = process.argv.slice(2);
const i = Number(chat);
const d = await boot(bin);
await sleep(800);
const page = async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`);
  let bytes = 0,
    frames = 0;
  ws.onmessage = (e) => {
    bytes += e.data.length;
    frames++;
  };
  await new Promise((r) => {
    ws.onopen = r;
  });
  return { ws, acp: await Acp.open(), side: () => ({ bytes, frames }) };
};
const pages = [];
for (let k = 0; k < Number(clients); k++) pages.push(await page());
for (let k = 0; k < Number(others); k++) if (k !== i) await pages[0].acp.resume(`c${k}`, cwd(k));
for (const p of pages) {
  p.ws.send(JSON.stringify({ type: 'subscribe', chatId: `c${i}` }));
  await p.acp.resume(`c${i}`, cwd(i));
}
await sleep(1200);
const first = pages[0];
const turn = (text) =>
  new Promise((ok) => {
    let seen = false;
    first.acp.on = (m) => {
      const t = JSON.stringify(m ?? '');
      if (t.includes('"running"')) seen = true;
      if (seen && t.includes('"idle"') && t.includes(`"c${i}"`)) ok();
    };
    void first.acp.call('session/prompt', { sessionId: `c${i}`, prompt: [{ type: 'text', text }] }).then((r) => {
      if (r.error) {
        console.log('refused', JSON.stringify(r.error));
        process.exit(1);
      }
    });
    setTimeout(ok, 90000);
  });
await turn('STREAM 5 100 0');
await sleep(1500);
for (const p of pages) {
  p.acp.bytes = 0;
  p.acp.frames = 0;
}
const s0 = first.side();
const a = ru(d.pid);
const t = performance.now();
let s;
if (file)
  s = spawn('/usr/bin/sample', [String(d.pid), String(Math.ceil(deltas / rate)), '1', '-mayDie', '-file', file], {
    stdio: 'ignore',
  });
await turn(`STREAM ${deltas} ${rate} ${tools} ${every}`);
const secs = (performance.now() - t) / 1000;
const u = diff(a, ru(d.pid));
const s1 = first.side();
const ev = Number(deltas) + 2 * Number(tools);
console.log(
  bin,
  `c${i}`,
  `${deltas}@${rate}/s tools ${tools} text every ${every} clients ${clients} others ${others}`,
  's',
  secs.toFixed(1),
  '| cpu%',
  (u.cpuMs / secs / 10).toFixed(1),
  'per event: cpu ms',
  (u.cpuMs / ev).toFixed(3),
  'Minstr',
  (u.minstr / ev).toFixed(2),
  '| acp frames',
  first.acp.frames,
  'KB',
  (first.acp.bytes / 1024).toFixed(0),
  'side frames',
  s1.frames - s0.frames,
  'KB',
  ((s1.bytes - s0.bytes) / 1024).toFixed(0),
  'fp',
  u.footprintMB,
  'wrote',
  u.writeMB,
);
if (s) await new Promise((r) => (s.exitCode === null ? s.on('exit', r) : r()));
for (const p of pages) {
  p.acp.close();
  p.ws.close();
}
await d.stop();
process.exit(0);
