import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { ElectronShell } from '@qlan-ro/mainframe-types';
import { ELECTRON, environment, fakeDaemon, freshProfile, remove, ROOT, runToEnd, start } from './harness';
import type { Daemon, Running } from './harness';

declare const mainframeShell: ElectronShell;

let daemon: Daemon;
let profile: string;
let running: Running | undefined;
beforeEach(async () => {
  daemon = await fakeDaemon();
  profile = freshProfile();
});
afterEach(async () => {
  daemon.work = { pid: 1, sessions: [], automation: null };
  await running?.app.close().catch(() => {});
  running = undefined;
  daemon.close();
  remove(profile);
});

const quitAndWait = async ({ app }: Running) => {
  const closed = app.waitForEvent('close');
  await app.evaluate(({ app }) => void setTimeout(() => app.quit()));
  await closed;
};

it('keeps what the page saved right before the quit, and where the window was', async () => {
  const first = (running = await start(profile, daemon.port));
  const placed = await first.app.evaluate(({ BrowserWindow, screen }) => {
    const { x, y } = screen.getPrimaryDisplay().workArea;
    BrowserWindow.getAllWindows()[0]!.setBounds({ x: x + 40, y: y + 30, width: 910, height: 640 });
    return BrowserWindow.getAllWindows()[0]!.getBounds();
  });
  await first.page.evaluate(() => localStorage.setItem('last-words', 'kept'));
  await quitAndWait(first);

  const second = (running = await start(profile, daemon.port));
  expect(await second.page.evaluate(() => localStorage.getItem('last-words'))).toBe('kept');
  const back = await second.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getBounds());
  expect(back).toEqual(placed);
});

it('lets only one copy run on a profile', async () => {
  running = await start(profile, daemon.port);
  await running.app.evaluate(({ app }) => {
    app.once('second-instance', () => Object.assign(globalThis, { told: true }));
  });
  expect(await runToEnd(ELECTRON, [ROOT], environment(profile, daemon.port))).toMatchObject({ status: 0 });
  await expect.poll(() => running!.app.evaluate(() => 'told' in globalThis)).toBe(true);
});

it('keeps running when its window closes', async () => {
  running = await start(profile, daemon.port);
  const left = await running.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]!.close();
    return BrowserWindow.getAllWindows().length;
  });
  expect(left).toBe(1);
  expect(await running.page.evaluate(() => document.title)).toBe('Mainframe');
});

/** Notes what the page hears, before anything is sent. */
const listen = (event: 'arrival' | 'link-opened') =>
  running!.page.evaluate((name) => {
    const heard: unknown[][] = [];
    Object.assign(window, { heard });
    mainframeShell.on(name as 'arrival', (...args) => void heard.push(args));
  }, event);
const heard = () => running!.page.evaluate(() => (window as unknown as { heard: unknown[][] }).heard);

it('asks the page before a quit that would stop agents, and quits on its word', async () => {
  const sessions = [{ title: 'Upgrade', project: 'atlas' }];
  daemon.work = { pid: 1, sessions, automation: null };
  running = await start(profile, daemon.port);
  await listen('arrival');
  await running.app.evaluate(({ app }) => void setTimeout(() => app.quit()));
  await expect.poll(heard).toEqual([['quit']]);
  const take = () => running!.page.evaluate(() => mainframeShell.takeArrival('quit'));
  expect(await take()).toEqual({ sessions, automation: null });
  expect(await take()).toBeNull();
  await new Promise((done) => setTimeout(done, 500));
  const closed = running.app.waitForEvent('close');
  await running.page.evaluate(() => void mainframeShell.quitNow());
  await closed;
});

it('tells the page that an invitation came, and nothing about any other link', async () => {
  running = await start(profile, daemon.port);
  await listen('link-opened');
  const part = 'a'.repeat(43);
  await running.app.evaluate(
    ({ app }, links) => links.forEach((link) => app.emit('open-url', { preventDefault: () => {} }, link)),
    [`mainframe://settings#${part}.${part}`, `mainframe://invite#${part}.${part}`],
  );
  await expect.poll(heard).toEqual([[]]);
});

it('has the menu of the Tauri app', async () => {
  running = await start(profile, daemon.port);
  const menus = await running.app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()!.items.map(({ submenu }) =>
      submenu!.items
        .filter(({ type }) => type !== 'separator')
        .map(({ label, accelerator }) => [label, accelerator ?? '']),
    ),
  );
  expect(menus.map((items) => items.map(([label]) => label))).toEqual([
    ['About Mainframe', 'Check for Updates…', 'Services', 'Hide Mainframe', 'Hide Others', 'Quit Mainframe'],
    ['Undo', 'Redo', 'Cut', 'Copy', 'Paste', 'Select All'],
    ['Minimize', 'Zoom', 'Previous Session', 'Previous Workspace Tab', 'Next Workspace Tab'],
  ]);
  expect(menus[2]!.slice(2).map(([, key]) => key)).toEqual(['CmdOrCtrl+W', 'CmdOrCtrl+Shift+[', 'CmdOrCtrl+Shift+]']);
});

it.each([
  ['a folder of its own', { MAINFRAME_ELECTRON_PROFILE: '' }, 'MAINFRAME_ELECTRON_PROFILE'],
  ['a daemon of the developer', { MAINFRAME_EXTERNAL_DAEMON: '' }, 'MAINFRAME_EXTERNAL_DAEMON'],
  ['a port that is not the installed app’s', { DAEMON_PORT: '31415' }, '31415'],
])('does not start without %s', async (_what, change, named) => {
  const ended = await runToEnd(ELECTRON, [ROOT], { ...environment(profile, daemon.port), ...change });
  expect(ended.status).toBe(1);
  expect(ended.output).toContain(named);
  for (const name of ['Electron', 'Mainframe', 'mainframe', '@qlan-ro/mainframe-app-electron'])
    expect(existsSync(join(homedir(), 'Library/Application Support', name)), name).toBe(false);
});
