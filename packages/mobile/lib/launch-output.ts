import { launchKey, useSandboxStore } from '../store/sandbox';
import { attachLaunchTerminal, getLaunchStatus } from './api';
import { daemonClient } from './daemon-client';

const ATTEMPTS = 5;
/** The read under way for each scope, and the connection it belongs to. */
const reading = new Map<string, { since: unknown; read: Promise<void> }>();

/** Reads again while the join is unclear. One read during which nothing new arrives settles it. */
async function readOutput(scope: string): Promise<void> {
  const split = scope.indexOf(':');
  for (let left = ATTEMPTS - 1; left >= 0; left--) {
    const asked = useSandboxStore.getState();
    const { outputBuffer } = await getLaunchStatus(scope.slice(0, split), { folder: scope.slice(split + 1) });
    await daemonClient.caughtUp();
    if (useSandboxStore.getState().adoptOutput(scope, outputBuffer ?? {}, asked, left === 0)) return;
  }
  throw new Error('The connection was lost.');
}

/** Resolves once the console shows all that the launch has printed by now. */
export async function loadLaunchOutput(scope: string, name: string): Promise<void> {
  const { complete, earlier } = useSandboxStore.getState();
  if (complete.has(launchKey(scope, name))) return daemonClient.caughtUp();
  let current = reading.get(scope);
  if (current?.since !== earlier) {
    const read = readOutput(scope).finally(() => {
      if (reading.get(scope)?.read === read) reading.delete(scope);
    });
    current = { since: earlier, read };
    reading.set(scope, current);
  }
  return current!.read;
}

/** The run that takes input, once the console shows what it printed before. */
export async function openLaunchTerminal(scope: string, name: string): Promise<string> {
  const run = await attachLaunchTerminal(scope, name);
  await loadLaunchOutput(scope, name);
  return run;
}
