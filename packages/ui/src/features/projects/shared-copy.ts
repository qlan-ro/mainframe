/** Which shared project a local one stands for, also as the copy of another worker's project. */
import { useSyncExternalStore } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import type { KnownCloud } from '../cloud/known';
import { useCloudView } from '../cloud/view';
import { boundProject, hasBinding, hasLocalBinding, projectAccess, useSharedWork } from '../cloud/workspace';
import { listWorkerBindings, subscribeWorkerBindings } from '../sessions/run-on/worker-bindings';
import type { Origin } from './placement/placement-store';

/** These copies, then the ones the person runs on them. */
function withSources(places: Origin[]): Origin[] {
  const sources = listWorkerBindings().filter(
    (b) =>
      !isWorkspace(b.originWorkerId) &&
      places.some((p) => p.workerId === b.workerId && p.projectId === b.workerProjectId),
  );
  return [...places, ...sources.map((b) => ({ workerId: b.originWorkerId, projectId: b.originProjectId }))];
}

/**
 * The Cloud project behind these copies, or behind the ones the person runs on them.
 * Null for a private project, undefined while Cloud hasn't said.
 */
export function sharedAs(places: Origin[]) {
  for (const { projectId, workerId } of withSources(places)) {
    const access = projectAccess(projectId, workerId);
    if (access || (access === undefined && hasLocalBinding(projectId, workerId))) return access;
  }
  return null;
}

/** The shared project these copies stand for as this device last saw it, which outlasts an outage. */
export function knownAs(known: KnownCloud, copies: Origin[]) {
  for (const { projectId, workerId } of copies) {
    const project = known.projects.find((p) => boundProject(known, p, workerId) === projectId);
    if (project) return project;
  }
  return null;
}

/** This project here, then the ones on other workers that the person runs on it. */
export function useCopies(projectId: string) {
  'use no memo'; // The bindings are read from localStorage, which the compiler would cache.
  useSyncExternalStore(subscribeWorkerBindings, () => JSON.stringify(listWorkerBindings()));
  return withSources([{ workerId: getActiveDaemon().id, projectId }]);
}

/** Whether this person shared the project from here once, or anyone did while nobody is signed in. An outage, signing out or lost access don't change it. */
export function useOnceShared(projectId: string) {
  'use no memo'; // The bindings are read from localStorage, which the compiler would cache.
  const view = useCloudView();
  const person = 'known' in view ? view.known : null;
  return useCopies(projectId).some((copy) => hasBinding(person, copy.projectId, copy.workerId));
}

/** `sharedAs` for a project on the active worker. */
export function useSharedAs(projectId: string) {
  'use no memo'; // The bindings are read from localStorage, which the compiler would cache.
  useSharedWork();
  useSyncExternalStore(subscribeWorkerBindings, () => JSON.stringify(listWorkerBindings()));
  return sharedAs([{ workerId: getActiveDaemon().id, projectId }]);
}

/** Whether bots in this project here follow a shared project's instructions instead of the ones kept here. */
export function useFollowsShared(projectId: string) {
  return useSharedAs(projectId) !== null;
}
