import { useUiPrefs } from '@/store/ui-prefs';
import { NO_FILTERS } from './todos-filters';
import { useTodosStore } from './use-todos-store';

/** Opens the Tasks page on one project's tasks. */
export function showProjectTasks(projectId: string) {
  useTodosStore.getState().setFilters({ ...NO_FILTERS, projects: [projectId] });
  useUiPrefs.getState().setSidebarView('tasks');
}
