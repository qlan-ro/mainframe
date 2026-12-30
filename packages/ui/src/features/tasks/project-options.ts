import type { Project } from '@qlan-ro/mainframe-types';
import type { Todo } from '@/lib/api/todos';
import type { ProjectOption } from './ProjectFilter';
import type { SharedTask } from './shared/use-shared-tasks';

/** The page's project filter: this worker's projects, then shared ones it has no page for, with their open tasks. */
export function projectOptions(
  projects: readonly Pick<Project, 'id' | 'name'>[],
  todos: readonly Todo[],
  shared: readonly SharedTask[],
): ProjectOption[] {
  const names = new Map(projects.map((p) => [p.id, p.name]));
  for (const { projectId, project } of shared) if (!names.has(projectId)) names.set(projectId, project.name);
  const open = [
    ...todos.filter((t) => t.status !== 'done').map((t) => t.project_id),
    ...shared.filter(({ issue }) => issue.status !== 'done').map((t) => t.projectId),
  ];
  return [...names].map(([value, label]) => ({ value, label, count: open.filter((id) => id === value).length }));
}
