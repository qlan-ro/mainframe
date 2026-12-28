// Provider routes when each CLI takes 300 ms to answer. usage: node providers.mjs <bin>
import { writeFileSync, chmodSync } from 'node:fs';
import { RUN, median } from './lib.mjs';
const ids = ['claude', 'codex', 'gemini'];
const paths = ids.map((i) => `${RUN}/tmp/slow-${i}`);
for (const p of paths) {
  writeFileSync(
    p,
    `#!/usr/bin/env node\nsetTimeout(() => { console.log('2.1.353 (Claude Code)'); process.exit(0); }, process.argv.includes('--version') ? 300 : 0);\n`,
  );
  chmodSync(p, 0o755);
}
process.env.EXTRA_EXEC = paths.join(':');
const { boot } = await import('./lib.mjs');
const bin = process.argv[2];
const d = await boot(bin);
const before = (await d.get('/api/settings/providers')).json;
const set = [];
for (const [k, i] of ids.entries())
  set.push(`${i}:${(await d.put(`/api/settings/providers/${i}`, { executablePath: paths[k] })).status}`);
const t = [];
for (let k = 0; k < 7; k++) t.push((await d.get('/api/settings/providers')).ms);
const a = await d.get('/api/adapters');
console.log(
  bin,
  set.join(' '),
  '| providers median',
  median(t).toFixed(0),
  'ms',
  '| adapters',
  a.ms.toFixed(0),
  'ms | ids',
  Object.keys(before.data ?? before).join(','),
);
await d.stop();
const e = await boot(bin);
const both = await Promise.all([e.get('/api/adapters'), e.get('/api/settings/providers')]);
console.log(bin, 'launch: adapters', both[0].ms.toFixed(0), 'ms, providers', both[1].ms.toFixed(0), 'ms');
for (const i of ids)
  await e.put(`/api/settings/providers/${i}`, {
    executablePath: i === 'claude' ? new URL('./fake-claude.cjs', import.meta.url).pathname : '',
  });
await e.stop();
process.exit(0);
