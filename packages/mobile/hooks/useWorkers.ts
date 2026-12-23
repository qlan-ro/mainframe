import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from 'expo-router';
import { create } from 'zustand';
import { directoryDenied, listWorker, pairingRejected, workerKey, type WorkerListing } from '../lib/worker-projects';
import { useTokenRevisions } from '../lib/token-store';
import { useServersStore, type Server } from '../store/servers';

export type WorkerState = 'loading' | 'connected' | 'offline' | 'needs-repair' | 'disconnected';
type Directory = {
  listing?: WorkerListing;
  state: Exclude<WorkerState, 'disconnected'>;
  refreshing?: boolean;
  incomplete?: boolean;
};

/** One paired worker, what this phone can do with it now and what it last listed. */
export type Worker = { server: Server; origin: string; state: WorkerState; listing?: WorkerListing };

const useDirectories = create<Record<string, Directory>>(() => ({}));
const directoryLanes = Array.from({ length: 3 }, () => Promise.resolve());

function pairedServers(servers: Server[], revisions: Record<string, number>) {
  return servers.map((server) => ({ server, origin: workerKey(server, revisions[server.id] ?? 0) }));
}

export function useWorkers(): Worker[] {
  const servers = useServersStore((s) => s.servers);
  const status = useServersStore((s) => s.status);
  const disconnected = useServersStore((s) => s.disconnected);
  const revisions = useTokenRevisions();
  const directories = useDirectories();
  return pairedServers(servers, revisions).map(({ server, origin }) => {
    const { listing, state = 'loading' } = directories[origin] ?? {};
    if (disconnected.includes(server.id)) return { server, origin, state: 'disconnected', listing };
    if (status[server.id] === 'needs-repair') return { server, origin, state: 'needs-repair' };
    return { server, origin, state, listing };
  });
}

type Paired = Pick<Worker, 'server' | 'origin'>;

async function loadDirectory({ server, origin }: Paired, signal: AbortSignal) {
  const known = useDirectories.getState()[origin]?.listing;
  const settle = (directory: Directory) => signal.aborted || useDirectories.setState({ [origin]: directory });
  try {
    settle({ state: 'connected', ...(await listWorker(server, origin, known, signal)) });
  } catch (error) {
    if (pairingRejected(error)) settle({ state: 'needs-repair' });
    else settle({ state: 'offline', listing: directoryDenied(error) ? undefined : known });
  }
}

function refreshDirectories(signal: AbortSignal) {
  const { servers, disconnected } = useServersStore.getState();
  const paired = pairedServers(servers, useTokenRevisions.getState());
  const pending = paired.filter(({ server }) => !disconnected.includes(server.id));
  const known = useDirectories.getState();
  const next = paired.map(({ origin }): [string, Directory] => {
    const directory = known[origin] ?? { state: 'loading' };
    return [origin, { ...directory, refreshing: pending.some((worker) => worker.origin === origin) }];
  });
  useDirectories.setState(Object.fromEntries(next), true);
  async function run() {
    while (!signal.aborted) {
      const worker = pending.shift();
      if (!worker) return;
      await loadDirectory(worker, signal);
    }
  }
  directoryLanes.forEach((previous, index) => {
    directoryLanes[index] = previous.then(run, run);
  });
}

/** Every worker's projects, read again when the screen or the app comes back to the front. */
export function useWorkerProjects() {
  const workers = useWorkers();
  const reachable = JSON.stringify(workers.map(({ origin, state }) => [origin, state === 'disconnected']));
  const focused = useIsFocused();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const appState = AppState.addEventListener('change', (state) => state === 'active' && retry((n) => n + 1));
    return () => appState.remove();
  }, []);
  useEffect(() => {
    if (!focused) return;
    const controller = new AbortController();
    refreshDirectories(controller.signal);
    return () => controller.abort();
  }, [reachable, focused, attempt]);

  const directories = useDirectories();
  const connected = workers.filter(({ state }) => state !== 'disconnected');
  return {
    workers,
    loading: connected.some(({ origin }) => directories[origin]?.refreshing),
    incomplete: connected.some(({ origin, state }) => state === 'offline' || directories[origin]?.incomplete),
    refresh: () => retry((n) => n + 1),
  };
}
