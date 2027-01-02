import { realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize } from 'node:path';

const IDENTIFIER = 'ro.qlan.mainframe';
/** The installed app's daemon. */
const INSTALLED_PORT = 31415;

export interface Places {
  home: string;
  appData: string;
}

/** The path with every link of its existing part resolved. */
function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(real(parent), path.slice(parent.length));
  }
}

function within(path: string, folder: string): boolean {
  // The disk of a Mac does not tell upper from lower case.
  const [inner, outer] = [real(path), real(folder)].map((each) => each.toLowerCase());
  return inner === outer || inner!.startsWith(`${outer}/`);
}

/** Where Chromium keeps its data. A local build names its own folder, apart from the installed app's. */
export function profileFolder(release: boolean, env: NodeJS.ProcessEnv, { home, appData }: Places): string {
  const installed = join(appData, IDENTIFIER);
  if (release) return join(installed, 'electron');
  const given = env['MAINFRAME_ELECTRON_PROFILE'];
  if (!given || !isAbsolute(given))
    throw new Error('Set MAINFRAME_ELECTRON_PROFILE to the full path of a folder for this build');
  const folder = normalize(given);
  if ([installed, join(home, '.mainframe')].some((own) => within(folder, own)))
    throw new Error('MAINFRAME_ELECTRON_PROFILE must lie outside the folders of the installed app');
  return folder;
}

/** The port of a daemon the developer started. This app does not start one yet. */
export function daemonPort(env: NodeJS.ProcessEnv): number {
  if (!['1', 'true'].includes(env['MAINFRAME_EXTERNAL_DAEMON'] ?? ''))
    throw new Error('Start a daemon yourself and set MAINFRAME_EXTERNAL_DAEMON=1 and DAEMON_PORT');
  const given = env['DAEMON_PORT'] ?? '';
  const port = /^\d{1,5}$/.test(given) ? Number(given) : 0;
  if (port < 1 || port > 65_535) throw new Error('DAEMON_PORT must be the port of your daemon');
  if (port === INSTALLED_PORT) throw new Error(`Port ${INSTALLED_PORT} belongs to the installed app`);
  return port;
}
