import { useEffect, useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { workerApi } from '../../projects/placement/worker-client';

type Linked = readonly (readonly [projectId: string, folders: string[]])[];

const NONE: Linked = [];

/** Reads two at a time, so a slow worker isn't flooded. What can't be read is left out. */
export async function readEach<T, R>(items: readonly T[], live: () => boolean, read: (item: T) => Promise<R[]>) {
  const queue = [...items];
  const found: R[] = [];
  async function next() {
    while (live() && queue.length) found.push(...(await read(queue.shift()!).catch(() => [])));
  }
  await Promise.all([next(), next()]);
  return found;
}

/** Every folder of the projects that link more than the one they are listed with. */
export function useLinkedFolders(workerId: string, projects: readonly Project[], enabled: boolean): Linked {
  const key = JSON.stringify([workerId, projects.filter((p) => p.kind === 'named').map((p) => p.id)]);
  const [result, setResult] = useState<{ key: string; linked: Linked }>();
  useEffect(() => {
    const [worker, ids] = JSON.parse(key) as [string, string[]];
    if (!enabled || !ids.length) return;
    let live = true;
    void workerApi(worker)
      .then((api) =>
        readEach(
          ids,
          () => live,
          async (id) => [[id, await api.projectFolders(id)] as const],
        ),
      )
      .then((linked) => live && setResult({ key, linked }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled, key]);
  return result?.key === key ? result.linked : NONE;
}
