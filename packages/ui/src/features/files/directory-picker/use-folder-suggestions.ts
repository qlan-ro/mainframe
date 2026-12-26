import { useEffect, useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useProjectsStore } from '@/store/projects';
import { useRecentDirectories } from '@/store/recent-directories';
import { workerApi, type WorkerApi } from '../../projects/placement/worker-client';
import { folderName } from '../../projects/folder-name';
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
  return { projects, paths, matches, projectOf, loading: linked.loading || siblings.loading };
}
