import { app, powerMonitor, session, type BrowserWindow } from 'electron';
import { join } from 'node:path';
import { PACKED, RELEASE } from './build-kind';
import { answerCalls } from './calls';
import { guardPage, guardSession } from './guards';
import { keepLink } from './handover';
import { invitation } from './invitation';
import { log } from './log';
import { installMenu } from './menu';
import { quitting } from './quit';
import { quitWork } from './quit-work';
import { serveApp } from './serve';
import { prepare } from './start';
import { bringForward, openWindow } from './window';

const { port, profile } = prepare();
const quiet = !RELEASE && process.env['MAINFRAME_ELECTRON_QUIET'] === '1';
/** A local build that is not packed takes the interface from where it is built. */
const ui = PACKED ? join(app.getAppPath(), 'ui') : join(app.getAppPath(), '../ui/dist');

let window: BrowserWindow | null = null;
const show = () => window && bringForward(window, quiet);

const quit = quitting({
  // Like today, a daemon the developer started counts as the app's own.
  work: () => quitWork(port, () => true),
  announce: () => {
    window?.webContents.send('arrival', 'quit');
    show();
  },
  end: () => app.quit(),
});

function openLink(address: string): void {
  const link = invitation(address);
  if (!link) return log('warn', 'links', 'ignored a link that is not an invitation');
  keepLink(link);
  window?.webContents.send('link-opened');
  show();
}

function start(): void {
  if (quiet) app.setActivationPolicy('accessory');
  guardSession(session.defaultSession);
  serveApp(session.defaultSession, ui, port);
  powerMonitor.on('shutdown', quit.macIsEnding);
  window = openWindow({ port, quiet, placementFile: join(profile, 'window.json'), isEnding: quit.isEnding });
  answerCalls(window, quit.quitNow);
  installMenu(window);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, quit.quitNow);
}

if (app.requestSingleInstanceLock()) {
  app.on('web-contents-created', (_event, contents) => guardPage(contents));
  app.on('second-instance', show);
  app.on('activate', show);
  app.on('open-url', (event, address) => {
    event.preventDefault();
    openLink(address);
  });
  app.on('before-quit', (event) => {
    if (!quit.request()) return event.preventDefault();
    session.defaultSession.flushStorageData();
  });
  app.whenReady().then(start, (error: Error) => {
    log('error', 'start', error.message);
    app.exit(1);
  });
} else app.exit(0);
