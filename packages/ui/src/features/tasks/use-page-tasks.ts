import { useProjects } from '@/features/sessions/use-projects';
import { projectOptions } from './project-options';
import { filterShared, useSharedTasks } from './shared/use-shared-tasks';
import { matchesFilters } from './todos-filters';
import { useMergedTodos, useTodosStore } from './use-todos-store';

/** The Tasks page's tasks and what its filter leaves of them, the same for the board and the sidebar list. */
export function usePageTasks(projectIds: readonly string[]) {
  const { projects } = useProjects();
  const own = useMergedTodos(projectIds);
  const shared = useSharedTasks();
  const chosen = useTodosStore((s) => s.filters);
  const options = projectOptions(projects, own.todos, shared.tasks);
  // A project can leave this worker while the filter still names it.
  const filters = { ...chosen, projects: chosen.projects.filter((id) => options.some(({ value }) => value === id)) };
  return {
    projects,
    own,
    shared,
    options,
    filters,
    /** More than one project is showing, so each task says which is its own. */
    multi: options.length > 1 && filters.projects.length !== 1,
    ownShown: own.todos.filter((todo) => matchesFilters(todo, filters)),
    sharedShown: filterShared(shared.tasks, filters),
  };
}
