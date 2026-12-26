import { useEffect, useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useProjectsStore } from '@/store/projects';
import { useRecentDirectories } from '@/store/recent-directories';
import { workerApi } from '../../projects/placement/worker-client';
import { folderName } from '../../projects/folder-name';
import { readEach, useLinkedFolders } from './use-linked-folders';

export function useFolderSuggestions(workerId: string, query: string, enabled = true) {
  const localProjects = useProjectsStore((s) => s.projects);
  const recent = useRecentDirectories((s) => (workerId === 'local' ? s.paths : s.workers[workerId]));
  const [history, setHistory] = useState<string[]>([]);
  useEffect(() => {
    if (!enabled || workerId !== 'local') return;
    let live = true;
    void workerApi(workerId)
      .then((api) => api.recentFolders())
      .then(({ folders }) => {
        if (live) setHistory(folders.map((f) => f.path));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled, workerId]);
  const [remote, setRemote] = useState<{ id: string; projects: Project[] }>();
  const here = workerId === getActiveDaemon().id;
  useEffect(() => {
    if (!enabled || here) return;
    let live = true;
    void workerApi(workerId)
      .then((api) => api.projects())
      .then((projects) => {
        if (live) setRemote({ id: workerId, projects });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled, here, workerId]);
  const projects = here ? localProjects : remote?.id === workerId ? remote.projects : [];
  const paths = [
    ...new Set([
      ...(workerId === 'local' ? history : []),
      ...(recent ?? []),
      ...projects.map((p) => p.path).filter(Boolean),
    ]),
  ];
  const searching = !!query.trim();
  const siblings = useSiblings(workerId, paths, searching);
  const linked = useLinkedFolders(workerId, projects, enabled && searching);
  const matches = [...new Set([...paths, ...linked.flatMap(([, folders]) => folders), ...siblings])].filter((path) =>
    folderName(path).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const projectOf = (path: string) =>
    projects.find((p) => p.path === path || linked.some(([id, folders]) => id === p.id && folders.includes(path)));
  return { projects, paths, matches, projectOf };
}

function useSiblings(workerId: string, paths: string[], enabled: boolean) {
  const parents = [...new Set(paths.filter((p) => p.lastIndexOf('/') > 0).map((p) => p.slice(0, p.lastIndexOf('/'))))];
  const key = JSON.stringify(parents);
  const [result, set] = useState<{ workerId: string; key: string; paths: string[] }>();
  useEffect(() => {
    if (!enabled || key === '[]') return;
    let live = true;
    const timer = setTimeout(async () => {
      const api = await workerApi(workerId).catch(() => null);
      if (!api || !live) return;
      const found = await readEach(
        JSON.parse(key) as string[],
        () => live,
        async (parent) => (await api.folders.openFolder(0, parent, { includeFiles: false })).entries.map((e) => e.path),
      );
      if (live) set({ workerId, key, paths: found });
    }, 180);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [enabled, key, workerId]);
  return enabled && result?.workerId === workerId && result.key === key ? result.paths : [];
}
