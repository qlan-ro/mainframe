import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from 'expo-router';
import { create } from 'zustand';
import type { Project } from '@qlan-ro/mainframe-types';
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
const RETRY_MS = 15_000;
const directoryLanes = Array.from({ length: 3 }, () => Promise.resolve());

function pairedServers(servers: Server[], revisions: Record<string, number>) {
  return servers.map((server) => ({ server, origin: workerKey(server, revisions[server.id] ?? 0) }));
}

/** Shows where a project stands before its worker is read again. */
export function showProjectPlace(origin: string, projectId: string, place: Pick<Project, 'pinnedAt' | 'hidden'>) {
  const directory = useDirectories.getState()[origin];
  if (!directory?.listing) return;
  const projects = directory.listing.projects.map((p) => (p.id === projectId ? { ...p, ...place } : p));
  useDirectories.setState({ [origin]: { ...directory, listing: { ...directory.listing, projects } } });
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

/** Every worker's projects, read again when the screen or the app comes back to the front, or while a part is missing. */
export function useWorkerProjects() {
  return useWorkerListings(useIsFocused());
}

/** The same outside a screen, while `focused`. */
export function useWorkerListings(focused: boolean) {
  const workers = useWorkers();
  const reachable = JSON.stringify(workers.map(({ origin, state }) => [origin, state === 'disconnected']));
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
  const loading = connected.some(({ origin }) => directories[origin]?.refreshing);
  const incomplete = connected.some(({ origin }) => directories[origin]?.incomplete);
  const missing = !loading && (incomplete || workers.some(({ state }) => state === 'offline'));
  useEffect(() => {
    if (!focused || !missing) return;
    const timer = setInterval(() => AppState.currentState === 'active' && retry((n) => n + 1), RETRY_MS);
    return () => clearInterval(timer);
  }, [focused, missing]);
  return {
    workers,
    loading,
    incomplete,
    refresh: () => retry((n) => n + 1),
  };
}
