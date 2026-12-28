import { useEffect, useState } from 'react';
import type { Project, RecentFolder } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useProjectsStore } from '@/store/projects';
import { useRecentDirectories } from '@/store/recent-directories';
import { workerApi, type WorkerApi } from '../../projects/placement/worker-client';
import { folderName } from '../../projects/folder-name';
import type { FolderGroup } from './FolderRows';
import { useWorkerAnswers } from './use-worker-answers';

const linkedFolders = (api: WorkerApi, projectId: string) => api.projectFolders(projectId);

const foldersIn = async (api: WorkerApi, parent: string) =>
  (await api.folders.openFolder(0, parent, { includeFiles: false })).entries.map((entry) => entry.path);

const parentsOf = (paths: string[]) => [
  ...new Set(paths.filter((p) => p.lastIndexOf('/') > 0).map((p) => p.slice(0, p.lastIndexOf('/')))),
];

export function useFolderSuggestions(workerId: string, query: string, enabled = true) {
  const localProjects = useProjectsStore((s) => s.projects);
  const recent = useRecentDirectories((s) => (workerId === 'local' ? s.paths : s.workers[workerId]));
  const [history, setHistory] = useState<{ id: string; folders: RecentFolder[] }>();
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void workerApi(workerId)
      .then((api) => api.recentFolders())
      .then(({ folders }) => {
        if (live) setHistory({ id: workerId, folders });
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
  const used = history?.id === workerId ? history.folders : [];
  const projectPaths = [...new Set(projects.map((p) => p.path).filter(Boolean))];
  const paths = [...new Set([...used.map((f) => f.path), ...(recent ?? []), ...projectPaths])];
  const searching = enabled && !!query.trim();
  const linked = useWorkerAnswers(
    workerId,
    projects.filter((p) => p.kind === 'named').map((p) => p.id),
    searching,
    linkedFolders,
  );
  const siblings = useWorkerAnswers(workerId, parentsOf(paths), searching, foldersIn);
  const matches = [...new Set([...paths, ...linked.answers.values(), ...siblings.answers.values()].flat())].filter(
    (path) => folderName(path).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const projectOf = (path: string) => projects.find((p) => p.path === path || linked.answers.get(p.id)?.includes(path));
  const usedAt = new Map(used.map((f) => [f.path, f.lastUsedAt]));
  const items = (list: string[]) => list.map((path) => ({ path, usedAt: usedAt.get(path) }));
  const others = paths.filter((path) => !projectPaths.includes(path));
  const start = [
    { title: 'Used with Claude Code or Codex', items: items(others.filter((path) => usedAt.has(path))) },
    { title: 'Picked before', items: items(others.filter((path) => !usedAt.has(path))) },
    { title: 'Already a project', items: items(projectPaths) },
  ];
  const groups: FolderGroup[] = query.trim() ? [{ items: items(matches) }] : start.filter((g) => g.items.length);
  return { projects, paths, groups, matches, projectOf, loading: linked.loading || siblings.loading };
}
