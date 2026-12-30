/**
 * Pure filter/sort helpers for the Tasks surface — the full Tasks board and the
 * session panel's Tasks section and the sidebar Tasks list, which order rows
 * with newestFirst.
 *
 * Ported from packages/app-electron/src/renderer/components/todos/TodoFilterBar.tsx
 * (lines 29–81). No side-effects; safe to test in isolation.
 */
import type { Todo, TodoPriority } from '@/lib/api/todos';
import { PRIORITY_NAMES, RESOLUTION_NAMES, TYPE_NAMES } from './task-names';

export interface TodoFilters {
  /** Project ids; empty means every project. */
  projects: string[];
  search: string;
}

export const NO_FILTERS: TodoFilters = { projects: [], search: '' };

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

const plain = (text: string) => text.toLowerCase().replace(/’/g, "'");
const IN_WORD = /[\p{L}\p{N}]/u;

function startsWord(text: string, word: string) {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1))
    if (at === 0 || !IN_WORD.test(text.charAt(at - 1)) || !IN_WORD.test(word.charAt(0))) return true;
  return false;
}

/** Every searched word starts a word of the card, so "low" does not bring up "slow". */
export function matchesSearch(card: readonly string[], { search }: TodoFilters) {
  const text = plain(card.join('\n'));
  return plain(search)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => startsWord(text, word));
}

export function hasActiveFilters({ projects, search }: TodoFilters): boolean {
  return projects.length > 0 || search.trim() !== '';
}

const cardWords = ({ title, number, type, priority, labels, resolution }: Todo) => [
  title,
  `#${number}`,
  TYPE_NAMES[type],
  PRIORITY_NAMES[priority],
  resolution ? RESOLUTION_NAMES[resolution] : '',
  ...labels,
];

export function matchesFilters(todo: Todo, f: TodoFilters): boolean {
  return inProjects(todo.project_id, f) && matchesSearch(cardWords(todo), f);
}
