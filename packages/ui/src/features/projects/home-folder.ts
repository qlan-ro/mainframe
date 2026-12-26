import { useEffect } from 'react';
import { create } from 'zustand';
import { workerApi } from './placement/worker-client';

/** Each worker's home folder, by worker, once it was read. */
const useHomes = create<Record<string, string>>(() => ({}));

export function rememberHome(workerId: string, home: string) {
  if (home.startsWith('/')) useHomes.setState({ [workerId]: home });
}

/** Undefined until the worker answers. With `ask`, a worker nobody asked yet is asked. */
export function useHomeFolder(workerId: string, ask = false) {
  const home = useHomes((s) => s[workerId]);
  useEffect(() => {
    if (!ask || home) return;
    void workerApi(workerId)
      .then((api) => api.folders.openFolder(0, '~', { includeFiles: false }))
      .then(({ path }) => rememberHome(workerId, path))
      .catch(() => undefined);
  }, [ask, home, workerId]);
  return home;
}

/** `path` as people write it, with ~ for their home folder. */
export function shortPath(path: string, home?: string): string {
  if (!home || (path !== home && !path.startsWith(home + '/'))) return path;
  return '~' + path.slice(home.length);
}
