/** The project here that stands for the draft's own but has no folder yet, as with a shared project joined without its code. */
import { useEffect, useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { linkedCopy } from '@/features/cloud/linked-copy';
import { getProjectFolders } from '@/lib/api/projects';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonPort } from '../runtime/daemon-port-context';
import type { RunOnHandoff } from './run-on-handoff';

/** Its id, `null` when there is none, and `undefined` until that is known. */
export function useFolderlessProject(
  handoff: RunOnHandoff | null,
  projects: readonly Project[],
  bound: Project | undefined,
): string | null | undefined {
  const port = useDaemonPort();
  const { worker, project } = handoff?.origin ?? {};
  const copy =
    !bound && worker && project && linkedCopy(getActiveDaemon().id, { workerId: worker.id, projectId: project.id });
  const own = bound ?? projects.find((p) => p.id === copy && p.available !== false);
  const id = own?.kind === 'named' ? own.id : undefined;
  const key = id && JSON.stringify([getActiveDaemon().id, id, own?.path]);
  const [read, setRead] = useState<{ key: string; empty: boolean }>();
  useEffect(() => {
    if (!id || !key) return;
    let live = true;
    getProjectFolders(port, id).then(
      (folders) => live && setRead({ key, empty: folders.length === 0 }),
      (error: unknown) => {
        console.warn('[run-on] could not read the project’s folders', error);
        if (live) setRead({ key, empty: false });
      },
    );
    return () => {
      live = false;
    };
  }, [port, id, key]);
  if (!id) return null;
  if (read?.key !== key) return undefined;
  return read?.empty ? id : null;
}
