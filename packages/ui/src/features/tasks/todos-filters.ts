/**
 * Pure filter/sort helpers for the Tasks surface — the full Tasks board and the
 * session panel's Tasks section and the sidebar Tasks list, which order rows
 * with newestFirst.
 *
 * Ported from packages/app-electron/src/renderer/components/todos/TodoFilterBar.tsx
 * (lines 29–81). No side-effects; safe to test in isolation.
 *
 * Search scope is todo.title ONLY — matches desktop behavior exactly.
 */
import type { Todo, TodoType, TodoPriority } from '@/lib/api/todos';

export interface TodoFilters {
  types: TodoType[];
  priorities: TodoPriority[];
  labels: string[];
  /** Project ids; empty means every project. */
  projects: string[];
  search: string;
}

export const NO_FILTERS: TodoFilters = { types: [], priorities: [], labels: [], projects: [], search: '' };

export type TodoSortKey = 'number' | 'priority' | 'type' | 'updated';
export type TodoSortDir = 'asc' | 'desc';

export interface TodoSort {
  key: TodoSortKey;
  dir: TodoSortDir;
}

// Matches the design's TD_PRI_RANK: critical=0 .. low=3, so ascending sort
// surfaces the most urgent todo first (see audit finding 9.4).
const PRIORITY_RANK: Record<TodoPriority, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export function sortTodos(todos: Todo[], sort: TodoSort): Todo[] {
  const dir = sort.dir === 'asc' ? 1 : -1;
  const copy = [...todos];
  copy.sort((a, b) => {
    switch (sort.key) {
      case 'number':
        return (a.number - b.number) * dir;
      case 'priority':
        // `?? 4` required under `noUncheckedIndexedAccess`:
        // PRIORITY_RANK[a.priority] is `number | undefined` in arithmetic.
        return ((PRIORITY_RANK[a.priority] ?? 4) - (PRIORITY_RANK[b.priority] ?? 4)) * dir;
      case 'type':
        return a.type.localeCompare(b.type) * dir;
      case 'updated':
        return (new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime()) * dir;
      default:
        return 0;
    }
  });
  return copy;
}

/**
 * Most recent first: the highest task number leads (numbers grow with each new
 * task). Ties — two projects' tasks sharing a number in a merged list — break
 * on creation time, newest first. Returns a copy.
 */
export function newestFirst(todos: readonly Todo[]): Todo[] {
  return [...todos].sort((a, b) => b.number - a.number || b.created_at.localeCompare(a.created_at));
}

export function extractAllLabels(todos: Todo[]): string[] {
  const set = new Set<string>();
  for (const t of todos) for (const l of t.labels) set.add(l);
  return [...set].sort();
}

export const inProjects = (projectId: string, { projects }: TodoFilters) =>
  projects.length === 0 || projects.includes(projectId);

export const matchesSearch = (title: string, { search }: TodoFilters) =>
  !search.trim() || title.toLowerCase().includes(search.toLowerCase());

export function hasActiveFilters(f: TodoFilters): boolean {
  return [f.types, f.priorities, f.labels, f.projects, f.search.trim()].some(({ length }) => length > 0);
}

export function matchesFilters(todo: Todo, f: TodoFilters): boolean {
  if (!inProjects(todo.project_id, f)) return false;
  if (f.types.length > 0 && !f.types.includes(todo.type)) return false;
  if (f.priorities.length > 0 && !f.priorities.includes(todo.priority)) return false;
  if (f.labels.length > 0 && !f.labels.some((l) => todo.labels.includes(l))) return false;
  return matchesSearch(todo.title, f);
}
