import { useEffect, useSyncExternalStore } from 'react';
import { ApiRequestError } from '@/lib/api/http';
import { setCloudLink } from '@/lib/api/projects';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { useProjectsStore } from '@/store/projects';
import { useSharedWork } from '../cloud/workspace';
import { listWorkerBindings, subscribeWorkerBindings } from '../sessions/run-on/worker-bindings';
import { sharedAs } from './shared-copy';

/** What each worker was told since launch, so an unchanged link is told once. */
const told = new Set<string>();

async function tell(port: number, workerId: string, projectId: string, cloudId: string) {
  const link = JSON.stringify([workerId, projectId, cloudId]);
  if (told.has(link)) return;
  told.add(link);
  try {
    await setCloudLink(port, projectId, cloudId);
  } catch (error) {
    // An older worker has no place for it. Any other failure is tried again with the next refresh.
    if (!(error instanceof ApiRequestError && error.status === 404)) told.delete(link);
  }
}

/**
 * Tells the active worker which shared project each of its projects is a copy of. Only this device knows, and a
 * phone paired with the worker reads it there to follow the same instructions.
 */
export function WorkerLinks({ port }: { port: number }) {
  'use no memo'; // The links are read from localStorage, which the compiler would cache.
  const snapshot = useSharedWork()?.snapshot;
  useSyncExternalStore(subscribeWorkerBindings, () => JSON.stringify(listWorkerBindings()));
  const projects = useProjectsStore((s) => s.projects);
  const workerId = getActiveDaemon().id;
  const links = isWorkspace(workerId)
    ? []
    : projects.map(({ id }) => [id, sharedAs([{ workerId, projectId: id }])?.project.id]);
  const state = JSON.stringify(links.filter(([, cloudId]) => cloudId));
  useEffect(() => {
    for (const [projectId, cloudId] of JSON.parse(state) as [string, string][])
      void tell(port, workerId, projectId, cloudId);
  }, [port, workerId, state, snapshot]);
  return null;
}
