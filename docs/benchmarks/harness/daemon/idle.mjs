// Idle cost with N open sessions and a connected page. usage: node idle.mjs <bin> <sessions> <seconds>
import { boot, ru, diff, sleep, Acp, cwd, PORT } from './lib.mjs';
const [bin, n, secs] = process.argv.slice(2);
const d = await boot(bin);
await sleep(3000);
const report = async (k) => {
  const a = ru(d.pid);
  await sleep(secs * 1000);
  const u = diff(a, ru(d.pid));
  console.log(
    bin,
    k.padEnd(34),
    'per s: cpu ms',
    (u.cpuMs / secs).toFixed(2),
    'Minstr',
    (u.minstr / secs).toFixed(2),
    'wakeups',
    (u.wakeups / secs).toFixed(1),
    'footprint',
    u.footprintMB,
    'peak',
    u.peakMB,
    'wrote',
    u.writeMB,
  );
};
await report('no client');
const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`);
await new Promise((r) => {
  ws.onopen = r;
});
const acp = await Acp.open();
for (let i = 0; i < Number(n); i++) {
  ws.send(JSON.stringify({ type: 'subscribe', chatId: `c${i}` }));
  await acp.resume(`c${i}`, cwd(i));
}
await sleep(4000);
await report(`page + ${n} open sessions`);
for (let i = 0; i < Number(n); i++) {
  acp.ws.send(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 900 + i,
      method: 'session/prompt',
      params: { sessionId: `c${i}`, prompt: [{ type: 'text', text: 'STREAM 20 200 1' }] },
    }),
  );
}
await sleep(9000);
await report(`page + ${n} sessions, CLI running`);
acp.close();
ws.close();
await d.stop();
process.exit(0);
