/** The app as a move sees it, over two fake workers. `start` runs it again as after a restart. */
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { vi } from 'vitest';
import { LINK_ID, MAC, STUDIO, twoWorkers, type TwoWorkers } from './two-workers';

const target = (id: string, label: string, baseUrl: string): DaemonTarget =>
  id === 'local'
    ? { id, kind: 'local', label, baseUrl, token: null }
    : { id, kind: 'remote', label, baseUrl, token: 't' };
export const TARGETS = [
  target('local', 'This Mac', MAC),
  target('studio', 'Studio', STUDIO),
  target('den', 'Den', 'http://den'),
];
export const registry = {
  reloadRemoteDaemons: async () => undefined,
  peekRemoteDaemons: () => TARGETS.slice(1),
  daemonTarget: async (id: string) => TARGETS.find((t) => t.id === id),
};

export const wait = (ms = 60_000) => vi.advanceTimersByTimeAsync(ms);

/** The app as it starts: whatever an earlier one held in memory is gone. */
export async function start() {
  vi.resetModules();
  const daemon = await import('@/lib/daemon/active-daemon');
  daemon.setActiveDaemon(TARGETS[0]!);
  const app = {
    ...daemon,
    ...(await import('../move-runner')),
    ...(await import('../moves')),
    ...(await import('../recovery')),
    ...(await import('../settle-move')),
    ...(await import('../last-worker')),
    ...(await import('../../chat/runtime/draft-stash')),
    ...(await import('../../chat/composer/unsent/open-composers')),
    ...(await import('../../chat/composer/segments/segment-store')),
    ...(await import('../fixed-worker')),
    ...(await import('../move-flow')),
  };
  const last = () => app.lastHandOffWorker(TARGETS.slice(1).map(({ id, label }) => ({ id, label })))?.id;
  const shown = () => app.moveOf('local', 'c1')?.state;
  return { ...app, last, shown };
}
type App = Awaited<ReturnType<typeof start>>;

/** Presses Hand off in the dialog, whose plan was just read. */
export async function handOff(app: App, leftOut?: string[]) {
  const here = app.fixedWorker({ id: 'local', label: 'This Mac' });
  const there = app.fixedWorker({ id: 'studio', label: 'Studio' });
  const to = { sourceId: 'local', chatId: 'c1', workerId: LINK_ID, projectId: 'p9', adapterId: 'claude' };
  const plan = await app.planMove(to, here.moves, there.moves);
  app.startMove({ plan: { ...plan, leftOut }, to: { id: 'studio', label: 'Studio' }, localId: 'p1' });
  return app.moveOf('local', 'c1')!.moveId;
}

/** Fake time, empty storage and two fresh workers. */
export function connect(): TwoWorkers {
  vi.useFakeTimers();
  localStorage.clear();
  const workers = twoWorkers();
  vi.stubGlobal('fetch', workers.fetch);
  return workers;
}
export function disconnect() {
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

export const MOVED = { active: ['studio'], spare: 0 };
export const STAYED = { active: ['mac'], spare: 0 };
/** The steps before the commit. */
export const BEFORE = ['export-stream', 'bundle', 'stage'];
