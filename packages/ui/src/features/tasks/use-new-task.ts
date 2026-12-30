import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useSharedWork } from '../cloud/workspace';
import { resolveDefaultTaskProject } from './resolve-default-project';
import { pageProjectId } from './shared/use-shared-tasks';
import type { TodoFilters } from './todos-filters';
import { useTasksModal } from './use-tasks-modal';

/**
 * Opens the form for a new task in the filtered project, or the default one without a filter. A shared project's
 * tasks are shared, so it gets the team's form. Null without a project to add to.
 */
export function useNewTask(projectIds: readonly string[], { projects }: TodoFilters): (() => void) | null {
  const activeProjectId = useActiveIdentity().projectId ?? null;
  const openEdit = useTasksModal((s) => s.openEdit);
  const openShared = useTasksModal((s) => s.openShared);
  const work = useSharedWork();
  const projectId = resolveDefaultTaskProject(projects.length > 0 ? projects : projectIds, activeProjectId);
  if (projectId === null) return null;
  const shared = work?.snapshot?.projects.find((p) => pageProjectId(work.account, p) === projectId);
  return () => (shared ? openShared({ newIn: shared }) : openEdit({ projectId, todoId: null }));
}
