/** What has to happen before Electron is ready, in this order. Nothing here waits. */
import { app } from 'electron';
import { PACKED, RELEASE } from './build-kind';
import { dropIgnored, refusedStart } from './launch-guard';
import { daemonPort, profileFolder } from './profile';
import { registerScheme } from './serve';

const MOCK_KEYCHAIN = 'use-mock-keychain';

function stop(reason: string): never {
  process.stderr.write(`Mainframe did not start: ${reason}\n`);
  process.exit(1);
}

export function prepare(): { port: number; profile: string } {
  // First of all: Chromium asks the real keychain as soon as it is up.
  if (!RELEASE) app.commandLine.appendSwitch(MOCK_KEYCHAIN);
  if (RELEASE || PACKED) {
    const refused = refusedStart([...process.execArgv, ...process.argv.slice(1)], process.env);
    if (refused) stop(`${refused} is not allowed`);
  }
  dropIgnored(process.env);
  try {
    const port = daemonPort(process.env);
    const places = { home: app.getPath('home'), appData: app.getPath('appData') };
    const profile = profileFolder(RELEASE, process.env, places);
    app.setName('Mainframe');
    app.setPath('userData', profile);
    registerScheme();
    return { port, profile };
  } catch (error) {
    return stop(error instanceof Error ? error.message : String(error));
  }
}
