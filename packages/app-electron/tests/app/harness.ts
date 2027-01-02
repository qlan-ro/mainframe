/** Starts the real app, hidden, with a profile and a daemon of its own. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electronPath from 'electron';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

export const ROOT = join(import.meta.dirname, '../..');
/** Under Node this package is the path of the program. */
export const ELECTRON = electronPath as unknown as string;

export interface Daemon {
  port: number;
  /** What `GET /api/quit-work` answers. */
  work: object;
  close(): void;
}

/** Answers every other request with 404. What the app does with a real daemon is not the subject here. */
export async function fakeDaemon(): Promise<Daemon> {
  const daemon: Daemon = { port: 0, work: { pid: 1, sessions: [], automation: null }, close: () => server.close() };
  const server: Server = createServer((request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    const preview = request.url?.startsWith('/api/html-preview-document/');
    if (preview) response.setHeader('Content-Type', 'text/html').end('<p id="preview">A preview</p>');
    else if (request.url === '/api/quit-work') response.end(JSON.stringify(daemon.work));
    else response.writeHead(404).end();
  });
  await new Promise<void>((up) => server.listen(0, '127.0.0.1', up));
  daemon.port = (server.address() as AddressInfo).port;
  return daemon;
}

export const freshProfile = () => mkdtempSync(join(tmpdir(), 'mf-electron-app-'));
export const remove = (folder: string) => rmSync(folder, { recursive: true, force: true, maxRetries: 5 });

export function environment(profile: string, port: number): Record<string, string> {
  return {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: process.env['HOME'] ?? '',
    TMPDIR: tmpdir(),
    MAINFRAME_ELECTRON_QUIET: '1',
    MAINFRAME_ELECTRON_PROFILE: profile,
    MAINFRAME_EXTERNAL_DAEMON: '1',
    DAEMON_PORT: String(port),
  };
}

export interface Running {
  app: ElectronApplication;
  page: Page;
}

export async function start(profile: string, port: number): Promise<Running> {
  const app = await _electron.launch({ executablePath: ELECTRON, args: [ROOT], env: environment(profile, port) });
  const page = await app.firstWindow();
  await page.waitForLoadState('load');
  return { app, page };
}

/** Runs a program to its end, for starts that must not become an app. One that does is ended. */
export async function runToEnd(program: string, args: string[], env: Record<string, string>) {
  const child = spawn(program, args, { env });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (part) => (output += part));
  const stop = setTimeout(() => child.kill('SIGKILL'), 8000);
  const [status, signal] = (await once(child, 'close')) as [number | null, string | null];
  clearTimeout(stop);
  return { status, signal, output };
}
