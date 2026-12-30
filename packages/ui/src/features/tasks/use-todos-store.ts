/**
 * Zustand store for the Tasks/Todos surface.
 *
 * Server state is bucketed by daemon and project: the Kanban modal follows its own
 * per-open scope while the session panel's card follows the active session, so
 * the two routinely hold different projects and a single flat list would let
 * whichever loaded last blank the other. Filter/sort state stays global — it
 * belongs to the user, not to a project. (The board is Kanban-only since the
 * 2026-10 redesign — there is no `view` field any more.)
 *
 * Mutations call lib/api/todos then refresh (refetch-on-mutation;
 * single-window, no WS event for todos). A task the daemon starts with a
 * chat's first message is read again on that chat's `chat.updated`
 * (task-start-subscriber.ts).
 *
 * The `port` and `projectId` are passed into load/mutation actions —
 * not held as store state — so the caller threads them from its own scope.
 *
 * Stale-completion guard: a sequence counter per daemon and project. A result is
 * discarded when a newer load for that same project has been issued since,
 * which keeps a slow response for one project from landing in another's bucket.
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import {
  listTodos,
  createTodo,
  updateTodo,
  moveTodo,
  type Todo,
  type CreateTodoInput,
  type UpdateTodoInput,
  type TodoStatus,
} from '@/lib/api/todos';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isDeleted, useDeletes } from '../undo-delete/pending';
import { NO_FILTERS, type TodoFilters, type TodoSort } from './todos-filters';

// Newest-first on open: the highest task number leads.
const DEFAULT_SORT: TodoSort = { key: 'number', dir: 'desc' };

/** One project's server state. */
export interface TodosEntry {
  /** Without those deleted a moment ago. */
  todos: Todo[];
  /** As the daemon listed them. */
  all?: Todo[];
  loading: boolean;
  error: string | null;
  /** A load has succeeded, so an empty list means no tasks. */
  loaded?: boolean;
}

// One shared instance for every unloaded project: a fresh object per read would
// hand useSyncExternalStore a new snapshot on every render.
const EMPTY_ENTRY: TodosEntry = Object.freeze({ todos: [] as Todo[], loading: false, error: null });

// Monotonic per daemon and project.
const _loadSeq = new Map<string, number>();

export const projectTodosKey = (projectId: string, daemonId = getActiveDaemon().id): string =>
  JSON.stringify([daemonId, projectId]);

function withoutDeleted(key: string, entry: TodosEntry): TodosEntry {
  const [worker] = JSON.parse(key) as [string];
  const all = entry.all ?? entry.todos;
  const todos = all.filter(({ id }) => !isDeleted({ kind: 'task', worker, key: id }));
  if (todos.length === entry.todos.length && todos.every((todo, i) => todo === entry.todos[i])) return entry;
  // `all` is there only while something is left out of it.
  const { all: _, ...rest } = entry;
  return todos.length === all.length ? { ...rest, todos } : { ...rest, all, todos };
}

/** A field left blank is sent as `undefined`, which an update reads as "leave it as it is". */
const orBlank = (value: unknown) => value ?? '';

/** A repeated request gets the task its first attempt made, so what was edited since is saved on it. */
async function createAsSent(port: number, input: CreateTodoInput): Promise<Todo> {
  const todo = await createTodo(port, input);
  const { requestId, projectId: _, ...fields } = input;
  const sent = Object.entries(fields).map(([key, value]) => [key, orBlank(value)] as const);
  const saved = sent.every(
    ([key, value]) => JSON.stringify(orBlank(todo[key as keyof Todo])) === JSON.stringify(value),
  );
  return !requestId || saved ? todo : updateTodo(port, todo.id, Object.fromEntries(sent));
}

interface TodosState {
  entries: Record<string, TodosEntry>;
  filters: TodoFilters;
  sort: TodoSort;
  load: (port: number, projectId: string) => Promise<void>;
  create: (port: number, input: CreateTodoInput, projectId: string) => Promise<Todo>;
  update: (port: number, id: string, input: UpdateTodoInput, projectId: string) => Promise<void>;
  move: (port: number, id: string, status: TodoStatus, projectId: string) => Promise<void>;
  setFilters: (f: TodoFilters) => void;
  setSort: (s: TodoSort) => void;
  resetFilters: () => void;
}

/** Read one project's bucket. `null` — no scope picked yet — reads as empty. */
export function selectProjectTodos(projectId: string | null): (state: TodosState) => TodosEntry {
  return (state) => (projectId === null ? EMPTY_ENTRY : (state.entries[projectTodosKey(projectId)] ?? EMPTY_ENTRY));
}

/**
 * Merges one or more projects' buckets — the multi-project Tasks read seam.
 * Concatenates in the CALLER's order (project-list order, per
 * `useTasksProjects`), which is what gives the merged list its project-order
 * tie-break once a status/priority/etc. sort is layered on top (stable sort
 * preserves this relative order for equal keys).
 *
 * Memoised against the store's `entries` (so it only recomputes when some
 * project's bucket actually changed, not on every unrelated store update —
 * filters/sort/view live in the same store) and the caller's `projectIds`
 * array — pass a stable (e.g. `useMemo`'d) array, or this recomputes every
 * render.
 */
export function useMergedTodos(projectIds: readonly string[]): TodosEntry {
  const entries = useTodosStore((s) => s.entries);
  const daemonId = getActiveDaemon().id;
  return useMemo(() => {
    let loading = false;
    let error: string | null = null;
    const todos: Todo[] = [];
    for (const id of projectIds) {
      const entry = entries[projectTodosKey(id, daemonId)];
      // A project nobody asked for yet may have tasks: an empty list is no answer.
      if (!entry || entry.loading) loading = true;
      if (!entry) continue;
      todos.push(...entry.todos);
      if (entry.error != null && error === null) error = entry.error;
    }
    return { todos, loading, error };
  }, [entries, projectIds, daemonId]);
}

export const useTodosStore = create<TodosState>((set, get) => ({
  entries: {},
  filters: NO_FILTERS,
  sort: DEFAULT_SORT,

  load: async (port, projectId) => {
    const key = projectTodosKey(projectId);
    const seq = (_loadSeq.get(key) ?? 0) + 1;
    _loadSeq.set(key, seq);
    const patch = (entry: TodosEntry) => set((state) => ({ entries: { ...state.entries, [key]: entry } }));
    const current = (): TodosEntry => get().entries[key] ?? EMPTY_ENTRY;

    patch({ ...current(), loading: true, error: null });
    try {
      const todos = await listTodos(port, projectId);
      // Drop stale result if a newer load for this bucket has started.
      if (seq !== _loadSeq.get(key)) return;
      patch(withoutDeleted(key, { todos, loading: false, error: null, loaded: true }));
    } catch (err) {
      if (seq !== _loadSeq.get(key)) return;
      patch({
        ...current(),
        loading: false,
        error: err instanceof Error ? err.message : 'Couldn’t load tasks',
      });
    }
  },

  create: async (port, input, projectId) => {
    const key = projectTodosKey(projectId);
    const todo = await createAsSent(port, { ...input, projectId });
    if (key === projectTodosKey(projectId)) await get().load(port, projectId);
    return todo;
  },

  update: async (port, id, input, projectId) => {
    const key = projectTodosKey(projectId);
    await updateTodo(port, id, input);
    if (key === projectTodosKey(projectId)) await get().load(port, projectId);
  },

  move: async (port, id, status, projectId) => {
    const key = projectTodosKey(projectId);
    await moveTodo(port, id, status);
    if (key === projectTodosKey(projectId)) await get().load(port, projectId);
  },

  setFilters: (filters) => set({ filters }),
  setSort: (sort) => set({ sort }),
  resetFilters: () => set({ filters: NO_FILTERS, sort: DEFAULT_SORT }),
}));

useDeletes.subscribe(() =>
  useTodosStore.setState(({ entries }) => ({
    entries: Object.fromEntries(Object.entries(entries).map(([key, entry]) => [key, withoutDeleted(key, entry)])),
  })),
);
