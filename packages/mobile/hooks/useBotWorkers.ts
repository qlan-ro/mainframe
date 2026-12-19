import { useEffect, useState } from 'react';
import { useIsFocused } from 'expo-router';
import { create } from 'zustand';
import { directoryDenied, listBotProjects, pairingRejected, workerKey, type BotProject } from '../lib/project-bots';
import { useTokenRevisions } from '../lib/token-store';
import { useServersStore, type Server } from '../store/servers';

type Directory = {
  projects: BotProject[];
  state: 'loading' | 'reachable' | 'offline' | 'needs-repair';
  incomplete?: boolean;
};

const useDirectories = create<Record<string, Directory>>(() => ({}));
const directoryLanes = Array.from({ length: 3 }, () => Promise.resolve());

function pairedServers(servers: Server[], revisions: Record<string, number>) {
  return servers.map((server) => ({ server, origin: workerKey(server, revisions[server.id] ?? 0) }));
}

export function useBotWorkers() {
  const servers = useServersStore((s) => s.servers);
  const status = useServersStore((s) => s.status);
  const revisions = useTokenRevisions();
  const directories = useDirectories();
  return pairedServers(servers, revisions).map(({ server, origin }) => {
    const directory = directories[origin];
    const state = status[server.id] === 'needs-repair' ? 'needs-repair' : (directory?.state ?? 'loading');
    return { server, origin, state, projects: state === 'needs-repair' ? [] : (directory?.projects ?? []) };
  });
}

export type BotWorker = ReturnType<typeof useBotWorkers>[number];

async function loadDirectory({ server, origin }: Pick<BotWorker, 'server' | 'origin'>, signal: AbortSignal) {
  try {
    const { projects, failed } = await listBotProjects(server, origin, signal);
    if (signal.aborted) return;
    useDirectories.setState((current) => ({
      [origin]: {
        projects: [...projects, ...(current[origin]?.projects.filter(({ id }) => failed.includes(id)) ?? [])],
        state: 'reachable',
        incomplete: failed.length > 0,
      },
    }));
  } catch (error) {
    if (signal.aborted) return;
    useDirectories.setState((current) => ({
      [origin]: pairingRejected(error)
        ? { projects: [], state: 'needs-repair' }
        : { projects: directoryDenied(error) ? [] : (current[origin]?.projects ?? []), state: 'offline' },
    }));
  }
}

function refreshDirectories(signal: AbortSignal) {
  const pending = pairedServers(useServersStore.getState().servers, useTokenRevisions.getState());
  const directories = useDirectories.getState();
  useDirectories.setState(
    Object.fromEntries(
      pending.map(({ origin }) => [origin, { projects: directories[origin]?.projects ?? [], state: 'loading' }]),
    ),
    true,
  );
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

export function useBotList() {
  const workers = useBotWorkers();
  const origins = JSON.stringify(workers.map(({ origin }) => origin));
  const focused = useIsFocused();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!focused) return;
    const controller = new AbortController();
    refreshDirectories(controller.signal);
    return () => controller.abort();
  }, [origins, focused, attempt]);

  const directories = useDirectories();
  return {
    workers,
    loading: workers.some(({ state }) => state === 'loading'),
    incomplete: workers.some(({ origin, state }) => state === 'offline' || directories[origin]?.incomplete),
    refresh: () => retry((n) => n + 1),
  };
}
