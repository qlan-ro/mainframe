import { useEffect, useMemo } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useStableList } from '@/lib/use-stable-list';
import { placeKey, showProjectNames } from '@/store/project-names';
import { placeIn, useSessionPlaces } from '@/store/session-places';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { useOwnListReady } from '../runtime/use-worker-index';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { sortByLatest, type SidebarProject } from './sidebar-projects';
import { useMergedProjects } from './use-merged-projects';

/** Every project on every worker, the one written in last first. */
export function useSidebarProjects(own: readonly Project[], items: readonly SessionItem[]): SidebarProject[] {
  const active = getActiveDaemon().id;
  const workers = useWorkerSessions((s) => s.workers);
  const ready = useOwnListReady();
  const places = useSessionPlaces((s) => s.places);
  const merged = useMergedProjects(own);

  useEffect(() => {
    const families = merged.map(({ places = [] }) => [...new Set(places.map((p) => p.projectId))]);
    useSidebarPrefs.getState().joinProjects(families.filter((family) => family.length > 1));
  }, [merged]);

  useEffect(() => {
    const names = merged.flatMap(({ name, places = [] }) =>
      places.map((p) => [placeKey(p.workerId, p.projectId), name] as const),
    );
    showProjectNames(new Map(names));
  }, [merged]);

  const sorted = useMemo(() => {
    const latest = new Map<string, number>();
    const add = (workerId: string, item: SessionItem) => {
      const key = placeKey(workerId, item.custom.projectId);
      latest.set(key, Math.max(latest.get(key) ?? 0, placeIn(places, workerId, item)));
    };
    for (const item of items) add(active, item);
    for (const [workerId, entry] of Object.entries(workers))
      if (workerId !== active || !ready) for (const item of entry.items) add(workerId, item);
    return sortByLatest(merged, (place) => latest.get(placeKey(place.workerId, place.projectId)) ?? 0);
  }, [merged, items, workers, active, ready, places]);
  return useStableList(sorted);
}
