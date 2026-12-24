/** Opens a person's window in headless Chromium and keeps it, so scripts can attach to it again and again. */
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import path from 'node:path';
import { PEOPLE, PORTS, REPO, RUN, WORKER_DOMAIN } from './setup.mjs';

const { chromium } = createRequire(path.join(REPO, 'packages/e2e/package.json'))('@playwright/test');
const person = PEOPLE.find(({ key }) => key === process.argv[2]);
/** The newest headless Chromium Playwright has on this Mac, so a run needs no download after a Playwright update. */
function installedChromium() {
  if (process.env.MF_LIVE_CHROMIUM) return process.env.MF_LIVE_CHROMIUM;
  const cache = path.join(homedir(), 'Library/Caches/ms-playwright');
  const newest = readdirSync(cache)
    .filter((name) => name.startsWith('chromium_headless_shell-'))
    .sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]))
    .at(-1);
  if (!newest) throw new Error('Run `npx playwright install chromium` first.');
  return path.join(cache, newest, 'chrome-headless-shell-mac-arm64/chrome-headless-shell');
}

const context = await chromium.launchPersistentContext(path.join(RUN, 'browser', person.key), {
  executablePath: installedChromium(),
  headless: true,
  viewport: { width: 1440, height: 900 },
  colorScheme: 'light',
  ignoreHTTPSErrors: true,
  args: [
    `--remote-debugging-port=${person.browser}`,
    `--host-resolver-rules=MAP github.com:443 127.0.0.1:${PORTS.tls}, MAP *.${WORKER_DOMAIN}:443 127.0.0.1:${PORTS.tls}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost`,
    '--ignore-certificate-errors',
    // Never the real microphone: it hears this file from the start each time the app opens it.
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${path.join(RUN, `microphone-${person.key}.wav`)}%noloop`,
    '--mute-audio',
  ],
});
/** What the window complains about goes to `logs/browser-<person>.log`. */
const note = (...parts) => process.stdout.write(`${new Date().toISOString()} ${parts.join(' ')}\n`);
context.on('weberror', (error) => note('PAGE ERROR', error.error().stack ?? error.error()));
context.on('console', (message) => {
  if (['error', 'warning'].includes(message.type())) note(message.type(), message.text());
});
context.on('response', (response) => {
  if (response.status() >= 400) note(response.status(), response.request().method(), response.url());
});
/** The browser host's maps, in the order it makes them, kept across reloads. */
await context.addInitScript(() => {
  let made = 0;
  globalThis.keptMap = () => {
    const key = `live-run:${made++}`;
    const map = new Map(JSON.parse(localStorage.getItem(key) ?? '[]'));
    for (const change of ['set', 'delete'])
      map[change] = (...args) => {
        const result = Map.prototype[change].apply(map, args);
        localStorage.setItem(key, JSON.stringify([...map]));
        return result;
      };
    return map;
  };
});
const drawn = path.join(RUN, `drawn-${person.key}`);
rmSync(drawn, { force: true });
const page = context.pages()[0] ?? (await context.newPage());
await page.goto(`http://localhost:${person.ui}`, { timeout: 120_000 });
await page.locator('#root button').first().waitFor({ timeout: 120_000 });
writeFileSync(drawn, '');
context.on('close', () => process.exit(0));
