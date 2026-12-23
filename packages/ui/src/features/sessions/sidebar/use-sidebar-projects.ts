import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useStableList } from '@/lib/use-stable-list';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { copyKey, linkedCopies, useSharedWork } from '../../cloud/workspace';
import { listWorkerBindings, subscribeWorkerBindings } from '../run-on/worker-bindings';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { useOwnListReady, useSessionWorkerIds } from '../runtime/use-worker-index';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import {
  mergeProjects,
  sortByActivity,
  type ProjectPlace,
  type SidebarProject,
  type WorkerProjects,
} from './sidebar-projects';

const sameLists = (a: WorkerProjects, b: WorkerProjects) =>
  a.workerId === b.workerId && a.online === b.online && a.projects === b.projects;
const placeKey = (workerId: string, projectId: string) => `${workerId}\n${projectId}`;

function useLinks(projects: readonly SidebarProject[]) {
  const work = useSharedWork();
  const bindings = useSyncExternalStore(subscribeWorkerBindings, () => JSON.stringify(listWorkerBindings()));
  return useMemo(() => {
    // Linking a project reloads the list, so the list says when to read the links again.
    void projects;
    const copies = work?.snapshot ? linkedCopies(work.account) : new Map<string, string>();
    const pairs = new Set(
      (JSON.parse(bindings) as ReturnType<typeof listWorkerBindings>).map((b) =>
        [placeKey(b.originWorkerId, b.originProjectId), placeKey(b.workerId, b.workerProjectId)].join('\n'),
      ),
    );
    const keyOf = (place: ProjectPlace) => placeKey(place.workerId, place.projectId);
    return {
      confirmed: (a: ProjectPlace, b: ProjectPlace) =>
        pairs.has([keyOf(a), keyOf(b)].join('\n')) || pairs.has([keyOf(b), keyOf(a)].join('\n')),
      cloudOf: (place: ProjectPlace) => copies.get(copyKey(place.workerId, place.projectId)),
    };
  }, [work?.account, work?.snapshot, bindings, projects]);
}

/** Every project on every worker, most recently active first. */
export function useSidebarProjects(own: readonly Project[], items: readonly SessionItem[]): SidebarProject[] {
  const active = getActiveDaemon().id;
  const ids = useSessionWorkerIds();
  const workers = useWorkerSessions((s) => s.workers);
  const ready = useOwnListReady();
  const connected = useIsConnected();
  const links = useLinks(own);
  const lists = useMemo(() => {
    const order = ids.includes(active) ? ids : [...ids, active];
    return order.flatMap((workerId) => {
      if (workerId === active && (ready || own.length > 0)) return [{ workerId, online: connected, projects: own }];
      const entry = workers[workerId];
      return entry ? [{ workerId, online: entry.online, projects: entry.projects }] : [];
    });
  }, [ids, active, ready, connected, own, workers]);
  // A session that changes on another worker must not rebuild the projects.
  const current = useStableList(lists, sameLists);
  const merged = useMemo(() => mergeProjects(current, active, links), [current, active, links]);

  useEffect(() => {
    const families = merged.map(({ places = [] }) => [...new Set(places.map((p) => p.projectId))]);
    useSidebarPrefs.getState().joinProjects(families.filter((family) => family.length > 1));
  }, [merged]);

  const sorted = useMemo(() => {
    const latest = new Map<string, number>();
    const add = (workerId: string, { custom }: SessionItem) => {
      const key = placeKey(workerId, custom.projectId);
      latest.set(key, Math.max(latest.get(key) ?? 0, custom.updatedAt));
    };
    for (const item of items) add(active, item);
    for (const [workerId, entry] of Object.entries(workers))
      if (workerId !== active || !ready) for (const item of entry.items) add(workerId, item);
    return sortByActivity(merged, (place) => latest.get(placeKey(place.workerId, place.projectId)) ?? 0);
  }, [merged, items, workers, active, ready]);
  return useStableList(sorted);
}
