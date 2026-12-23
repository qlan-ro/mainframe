import { useMemo, useSyncExternalStore } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useStableList } from '@/lib/use-stable-list';
import { placeKey, underOwnNames } from '@/store/project-names';
import { copyKey, linkedCopies, useSharedWork } from '../../cloud/workspace';
import { listWorkerBindings, subscribeWorkerBindings } from '../run-on/worker-bindings';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { useOwnListReady, useSessionWorkerIds } from '../runtime/use-worker-index';
import { mergeProjects, type ProjectPlace, type SidebarProject, type WorkerProjects } from './sidebar-projects';

const sameLists = (a: WorkerProjects, b: WorkerProjects) =>
  a.workerId === b.workerId && a.online === b.online && a.projects === b.projects;

function useLinks(projects: readonly SidebarProject[]) {
  const work = useSharedWork();
  const bindings = useSyncExternalStore(subscribeWorkerBindings, () => JSON.stringify(listWorkerBindings()));
  return useMemo(() => {
    // Linking a project reloads the list, so the list says when to read the links again.
    void projects;
    const copies = work?.snapshot ? linkedCopies(work.account, work.snapshot.projects) : new Map<string, string>();
    const pairs = new Set(
      (JSON.parse(bindings) as ReturnType<typeof listWorkerBindings>).map((b) =>
        [placeKey(b.originWorkerId, b.originProjectId), placeKey(b.workerId, b.workerProjectId)].join('\n'),
      ),
    );
    const keyOf = (place: ProjectPlace) => placeKey(place.workerId, place.projectId);
    const isPair = (original: ProjectPlace, copy: ProjectPlace) => pairs.has([keyOf(original), keyOf(copy)].join('\n'));
    return {
      confirmed: (a: ProjectPlace, b: ProjectPlace) => isPair(a, b) || isPair(b, a),
      standsFor: (copy: ProjectPlace, original: ProjectPlace) => isPair(original, copy),
      cloudOf: (place: ProjectPlace) => copies.get(copyKey(place.workerId, place.projectId)),
      sharedName: (cloud: string) => work?.snapshot?.projects.find(({ id }) => id === cloud)?.name,
    };
  }, [work?.account, work?.snapshot, bindings, projects]);
}

/** Every project on every worker, with one that several workers have as one row. */
export function useMergedProjects(own: readonly Project[]): SidebarProject[] {
  const active = getActiveDaemon().id;
  const ids = useSessionWorkerIds();
  const workers = useWorkerSessions((s) => s.workers);
  const ready = useOwnListReady();
  const connected = useIsConnected();
  const links = useLinks(own);
  // The names come out of this list, so it can't start from the ones it gave.
  const listed = useMemo(() => underOwnNames(own), [own]);
  const lists = useMemo(() => {
    const order = ids.includes(active) ? ids : [...ids, active];
    return order.flatMap((workerId) => {
      if (workerId === active && (ready || own.length > 0)) return [{ workerId, online: connected, projects: listed }];
      const entry = workers[workerId];
      return entry ? [{ workerId, online: entry.online, projects: entry.projects }] : [];
    });
  }, [ids, active, ready, connected, own, listed, workers]);
  // A session that changes on another worker must not rebuild the projects.
  const current = useStableList(lists, sameLists);
  return useMemo(() => mergeProjects(current, active, links), [current, active, links]);
}
