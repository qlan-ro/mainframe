/** Which shared project a local one stands for, also as the copy of another worker's project. */
import { useSyncExternalStore } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { hasLocalBinding, projectAccess, useSharedWork } from '../cloud/workspace';
import { listWorkerBindings, subscribeWorkerBindings } from '../sessions/run-on/worker-bindings';
import type { Origin } from './placement/placement-store';

/**
 * The Cloud project behind these copies, or behind the ones the person runs on them.
 * Null for a private project, undefined while Cloud hasn't said.
 */
export function sharedAs(places: Origin[]) {
  const sources = listWorkerBindings().filter(
    (b) =>
      !isWorkspace(b.originWorkerId) &&
      places.some((p) => p.workerId === b.workerId && p.projectId === b.workerProjectId),
  );
  const copies = [...places, ...sources.map((b) => ({ workerId: b.originWorkerId, projectId: b.originProjectId }))];
  for (const { projectId, workerId } of copies) {
    const access = projectAccess(projectId, workerId);
    if (access || (access === undefined && hasLocalBinding(projectId, workerId))) return access;
  }
  return null;
}

/** Whether bots in this project here follow a shared project's instructions instead of the ones kept here. */
export function useFollowsShared(projectId: string) {
  'use no memo'; // The bindings are read from localStorage, which the compiler would cache.
  useSharedWork();
  useSyncExternalStore(subscribeWorkerBindings, () => JSON.stringify(listWorkerBindings()));
  return sharedAs([{ workerId: getActiveDaemon().id, projectId }]) !== null;
}
