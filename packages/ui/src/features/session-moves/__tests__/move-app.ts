/** The app with a chat on this Mac and another worker. `start` runs it again as after a restart. Only `fetch` is fake. */
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { afterEach, beforeAll, beforeEach, vi } from 'vitest';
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
vi.mock('../../daemon/use-daemon-registry', () => ({
  reloadRemoteDaemons: async () => undefined,
  peekRemoteDaemons: () => TARGETS.slice(1),
  daemonTarget: async (id: string) => TARGETS.find((t) => t.id === id),
}));

export let workers: TwoWorkers;
export const MINUTE = 60_000;
export const wait = (ms = MINUTE) => vi.advanceTimersByTimeAsync(ms);

/** The app as it starts: whatever an earlier one held in memory is gone. */
export async function start() {
  vi.resetModules();
  const daemon = await import('@/lib/daemon/active-daemon');
  daemon.setActiveDaemon(TARGETS[0]!);
  const { useWorkerSessions } = await import('../../sessions/runtime/worker-sessions');
  const items = [
    { id: 'c1', custom: { temporary: false } } as import('../../sessions/view-model/chat-to-thread-custom').SessionItem,
  ];
  useWorkerSessions.setState({ workers: { local: { online: true, items, projects: [], bots: {}, unread: [] } } });
  const app = {
    ...daemon,
    ...(await import('../move-runner')),
    ...(await import('../moves')),
    ...(await import('../recovery')),
    ...(await import('../settle-move')),
    ...(await import('../last-worker')),
    ...(await import('../../chat/runtime/draft-stash')),
    ...(await import('../../chat/outbox/open-composers')),
    ...(await import('../../chat/composer/segments/segment-store')),
    ...(await import('../../chat/composer/draft-content/draft-content-store')),
    ...(await import('../../editor/inline-comments/pending-notes-store')),
    ...(await import('../../sessions/new-thread/unsent-in-chat')),
    outbox: await import('../../chat/outbox/outbox'),
    ...(await import('../../chat/outbox/reconcile')),
    ...(await import('../fixed-worker')),
    ...(await import('../move-flow')),
  };
  const last = () => app.lastHandOffWorker(TARGETS.slice(1).map(({ id, label }) => ({ id, label })))?.id;
  const shown = () => app.moveOf('local', 'c1')?.state;
  return { ...app, last, shown };
}
export type App = Awaited<ReturnType<typeof start>>;

/** Presses Hand off in the dialog, whose plan was just read. */
export async function requestMove(app: App, leftOut?: string[]) {
  const here = app.fixedWorker({ id: 'local', label: 'This Mac' });
  const there = app.fixedWorker({ id: 'studio', label: 'Studio' });
  const to = { sourceId: 'local', chatId: 'c1', workerId: LINK_ID, projectId: 'p9', adapterId: 'claude' };
  const plan = await app.planMove(to, here.moves, there.moves);
  app.startMove({ plan: { ...plan, leftOut }, to: { id: 'studio', label: 'Studio' }, localId: 'p1' });
}

export async function handOff(app: App, leftOut?: string[]) {
  await requestMove(app, leftOut);
  return app.moveOf('local', 'c1')!.moveId;
}

export const MOVED = { active: ['studio'], spare: 0 };
export const STAYED = { active: ['mac'], spare: 0 };
/** The steps before the commit. */
export const BEFORE = ['export-stream', 'bundle', 'stage'];

export function quit() {
  workers.quit();
  vi.clearAllTimers();
}

// The first import compiles the whole feature.
beforeAll(async () => void (await start()), 60_000);
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  workers = twoWorkers();
  vi.stubGlobal('fetch', workers.fetch);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
