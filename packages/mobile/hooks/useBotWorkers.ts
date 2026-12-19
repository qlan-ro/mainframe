import { useEffect, useState } from 'react';
import { useIsFocused } from 'expo-router';
import { create } from 'zustand';
import { listBotProjects, workerKey, type BotProject } from '../lib/project-bots';
import { useTokenRevisions } from '../lib/token-store';
import { useServersStore } from '../store/servers';

const useDirectories = create<Record<string, BotProject[]>>(() => ({}));

export function useBotWorkers() {
  const servers = useServersStore((s) => s.servers);
  const active = useServersStore((s) => s.activeId);
  const status = useServersStore((s) => s.status);
  const revisions = useTokenRevisions();
  const directories = useDirectories();
  return servers.map((server) => {
    const origin = workerKey(server, revisions[server.id] ?? 0);
    const state = active === server.id || status[server.id] === 'needs-repair' ? status[server.id] : undefined;
    return { server, origin, state, projects: directories[origin] ?? [] };
  });
}

export type BotWorker = ReturnType<typeof useBotWorkers>[number];

export function useBotList() {
  const workers = useBotWorkers();
  const origin = workers.find((worker) => worker.state === 'connected')?.origin;
  const focused = useIsFocused();
  const [attempt, retry] = useState(0);
  const [progress, setProgress] = useState<'loading' | 'done' | 'error'>('loading');
  useEffect(() => {
    if (!focused || !origin) return;
    let cancelled = false;
    setProgress('loading');
    void listBotProjects(origin).then(
      ({ projects, incomplete }) => {
        if (cancelled) return;
        useDirectories.setState({ [origin]: projects });
        setProgress(incomplete ? 'error' : 'done');
      },
      () => {
        if (!cancelled) setProgress('error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [origin, focused, attempt]);

  return { workers, progress: origin ? progress : 'offline', refresh: () => retry((n) => n + 1) };
}
