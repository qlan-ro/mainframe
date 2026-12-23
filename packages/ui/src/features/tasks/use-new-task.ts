import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { resolveDefaultTaskProject } from './resolve-default-project';
import { useTasksModal } from './use-tasks-modal';

/** Opens the create form, seeded with the default project. Null without a project to add to. */
export function useNewTask(projectIds: readonly string[]): (() => void) | null {
  const activeProjectId = useActiveIdentity().projectId ?? null;
  const openEdit = useTasksModal((s) => s.openEdit);
  const projectId = resolveDefaultTaskProject(projectIds, activeProjectId);
  return projectId === null ? null : () => openEdit({ projectId, todoId: null });
}
