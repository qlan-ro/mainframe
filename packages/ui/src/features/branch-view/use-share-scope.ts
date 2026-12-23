import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useProjectsStore } from '@/store/projects';
import { useSharedWork } from '../cloud/workspace';
import { useMergedProjects } from '../sessions/sidebar/use-merged-projects';
import { shareScope, type ShareScope } from './scope';

/**
 * The shared project a chat of `localId` can be shared in. A project on another
 * of this person's workers has no link of its own, so it counts as the shared
 * one the sidebar lists it under. The Share dialog names that project.
 */
export function useShareScope(localId: string | undefined): ShareScope | undefined {
  const work = useSharedWork(localId);
  const projects = useProjectsStore((s) => s.projects);
  const merged = useMergedProjects(projects);
  if (!localId || !work || work.project) return shareScope(localId, work);
  const here = getActiveDaemon().id;
  const row = merged.find(({ places }) => places?.some((p) => p.workerId === here && p.projectId === localId));
  return shareScope(localId, { ...work, project: work.snapshot?.projects.find(({ id }) => id === row?.cloud) });
}
