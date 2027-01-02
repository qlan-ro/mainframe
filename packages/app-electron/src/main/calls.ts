/** What the page may ask for. Each call checks who asks and with what, in `callsFrom`. */
import { app, nativeTheme, shell, type BrowserWindow } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { LogRecordSchema, OpenExternalSchema, type AppInfo } from '@qlan-ro/mainframe-types';
import { z } from 'zod';
import { externalAddress } from './external';
import { takeArrival, takeLink } from './handover';
import { callsFrom } from './ipc';
import { log } from './log';
import { closeWindow, setMaterial } from './window';

const NOTHING = z.tuple([]);

async function computerName(): Promise<string | undefined> {
  try {
    const { stdout } = await promisify(execFile)('/usr/sbin/scutil', ['--get', 'ComputerName']);
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

async function appInfo(): Promise<AppInfo> {
  return {
    version: app.getVersion(),
    author: 'Mainframe Contributors',
    homedir: app.getPath('home'),
    computerName: await computerName(),
  };
}

async function openExternal(address: string): Promise<void> {
  const allowed = externalAddress(address);
  if (!allowed) throw new Error('Mainframe does not open this kind of address');
  await shell.openExternal(allowed);
}

export function answerCalls(window: BrowserWindow, quitNow: () => void): void {
  const handle = callsFrom(window.webContents);
  handle('app-info', NOTHING, appInfo);
  handle('open-external', z.tuple([OpenExternalSchema]), openExternal);
  handle('in-front', NOTHING, () => window.isFocused());
  handle('window-theme', z.tuple([z.enum(['light', 'dark']).nullable()]), (theme) => {
    nativeTheme.themeSource = theme ?? 'system';
  });
  handle('sidebar-material', z.tuple([z.boolean(), z.boolean()]), (shown, dark) => setMaterial(window, shown, dark));
  handle('close-window', NOTHING, () => closeWindow(window));
  handle('quit-now', NOTHING, quitNow);
  handle('take-arrival', z.tuple([z.enum(['quit', 'text', 'banner'])]), takeArrival);
  handle('take-link', NOTHING, takeLink);
  handle('log', z.tuple([LogRecordSchema]), ({ level, module, message, data }) => log(level, module, message, data));
}
