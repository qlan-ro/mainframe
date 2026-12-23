/**
 * TasksBoard — the Tasks board, filling the body while `sidebarView` is
 * 'tasks' (D1): this person's own tasks of every project on this worker and
 * the tasks of every shared project, narrowed by the filter bar.
 *
 * GitHub sync belongs to one repo, so its control shows once the filter (or
 * the worker) leaves a single project. "New task" is in the sidebar list.
 *
 * The board loads every project's bucket itself; the sidebar list does too,
 * and the store's per-project sequence guard keeps the two safe. The edit
 * modal is `TasksModalHost`'s, opened through `useTasksModal.openEdit`.
 *
 * `onClose` is optional: body mode (`TasksSurface`) passes none and the close
 * button doesn't render.
 *
 * data-testid="tasks-board".
 */
import React from 'react';
import { ListChecks, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useProjects } from '@/features/sessions/use-projects';
import { useMergedTodos, useTodosStore } from './use-todos-store';
import { extractAllLabels, hasActiveFilters, inProjects, matchesFilters, sortTodos } from './todos-filters';
import { SharedTaskDialog } from './shared/SharedTaskDialog';
import { filterShared, useSharedTasks, type SharedTask } from './shared/use-shared-tasks';
import { TasksLoadError } from './TasksLoadError';
import { projectOptions } from './project-options';
import { TasksFilterBar } from './TasksFilterBar';
import { TaskBoardView } from './TaskBoardView';
import { useTasksModal } from './use-tasks-modal';
import { GitHubSyncControl } from './github/GitHubSyncControl';
import { SyncRunBanner } from './github/SyncRunBanner';
import { LinkRepoDialog } from './github/LinkRepoDialog';
import { ImportIssuesDialog } from './github/ImportIssuesDialog';
import { PublishTaskDialog } from './github/PublishTaskDialog';
import { SyncReportDialog } from './github/SyncReportDialog';
import { UpdateTokenDialog } from './github/UpdateTokenDialog';
import { useGitHubSyncStore } from './github/use-github-sync-store';
import type { Todo } from '@/lib/api/todos';

interface Props {
  port: number;
  projectIds: string[];
  onStartSession: (todo: Todo) => void;
  /** Renders the close button only when provided — body mode passes none. */
  onClose?: () => void;
}

export function TasksBoard({ port, projectIds, onStartSession, onClose }: Props): React.ReactElement {
  const { projects } = useProjects();
  const { todos: all, loading, error } = useMergedTodos(projectIds);
  const shared = useSharedTasks();
  const [opened, openShared] = React.useState<SharedTask>();
  const { load, filters: chosen, sort, move, remove, setFilters, setSort } = useTodosStore();
  const options = projectOptions(projects, all, shared.tasks);
  // A project can leave this worker while the filter still names it.
  const filters = { ...chosen, projects: chosen.projects.filter((id) => options.some(({ value }) => value === id)) };
  const todos = all.filter((t) => inProjects(t.project_id, filters));
  const shown = projectIds.filter((id) => inProjects(id, filters));
  const singleProjectId = shown.length === 1 ? (shown[0] ?? null) : null;
  const { init: initSync, load: loadSync } = useGitHubSyncStore();
  const openEdit = useTasksModal((s) => s.openEdit);

  const reload = React.useCallback(() => {
    // Fired without awaiting each other — every project's load starts
    // concurrently; the store's per-project sequence guard keeps a slow
    // response from landing in the wrong bucket.
    for (const id of projectIds) void load(port, id);
  }, [port, projectIds, load]);
  React.useEffect(reload, [reload]);

  React.useEffect(() => {
    if (singleProjectId == null) return;
    initSync(port, singleProjectId);
    void loadSync();
  }, [port, singleProjectId, initSync, loadSync]);

  const allLabels = extractAllLabels(todos);
  // `todos` is already in project-list order, so the stable sort below keeps
  // that as the tie-break for equal sort keys.
  const filtered = sortTodos(
    todos.filter((t) => matchesFilters(t, filters)),
    sort,
  );
  const listed = [...todos, ...shared.tasks.filter((t) => inProjects(t.projectId, filters)).map((t) => t.issue)];
  const doneCount = listed.filter((t) => t.status === 'done').length;

  function handleEdit(todo: Todo) {
    openEdit({ projectId: todo.project_id, todoId: todo.id });
  }

  function handleDelete(id: string) {
    const todo = todos.find((t) => t.id === id);
    if (!todo) return;
    void remove(port, id, todo.project_id);
  }

  function handleMove(port: number, id: string, status: Todo['status'], moveProjectId: string) {
    return move(port, id, status, moveProjectId);
  }

  function handleStart(todo: Todo) {
    onStartSession(todo);
  }

  return (
    // flex-1, not h-full: DialogContent only sets min/max-height (no explicit
    // height), so percentage sizing here doesn't resolve reliably — flex-grow
    // makes this fill available space regardless, threading through to
    // TaskBoardView (already flex-1) and the board's columns.
    <div data-testid="tasks-board" className="flex flex-1 flex-col min-h-0 overflow-hidden">
      {/* Header band. Close sits at the far RIGHT — every dialog closes on the
          right (stock shadcn position); the old left-side X predates the port. */}
      <div className="flex h-[52px] shrink-0 items-center gap-4 border-b px-4">
        <ListChecks size={15} className="shrink-0 text-accent-ink" aria-hidden />
        <span className="text-base font-semibold text-foreground">Tasks</span>
        <Badge variant="secondary" className="font-mono text-xs font-normal text-muted-foreground">
          {listed.length - doneCount} active · {doneCount} done
        </Badge>

        {/* Pushes the GitHub control / close button to the right — the
            List/Board switch and "New task" button used to do this; both
            moved out (board-only now; "New task" is the sidebar's action row). */}
        <span className="ml-auto" />

        {singleProjectId != null && <GitHubSyncControl />}

        {onClose != null && (
          <Button variant="ghost" size="icon-sm" data-testid="tasks-board-close" onClick={onClose} aria-label="Close">
            <X />
          </Button>
        )}
      </div>

      <SyncRunBanner />

      {/* Filter bar */}
      <TasksFilterBar
        filters={filters}
        onChange={setFilters}
        allLabels={allLabels}
        sort={sort}
        onSortChange={setSort}
        todos={todos}
        projects={options}
      />
      <TasksLoadError own={error !== null} shared={shared.failed} retry={reload} />

      {/* Body — only blank to the loading state on the first load (no todos
          yet for ANY project in scope); a refetch (e.g. reopening the modal)
          keeps the previous list rendered. */}
      {loading && listed.length === 0 ? (
        <div
          data-testid="tasks-board-loading"
          className="flex-1 flex items-center justify-center text-xs text-muted-foreground"
        >
          Loading tasks…
        </div>
      ) : (
        <TaskBoardView
          port={port}
          todos={filtered}
          shared={filterShared(shared.tasks, filters)}
          filtersActive={hasActiveFilters(filters)}
          projects={projects}
          multi={options.length > 1 && filters.projects.length !== 1}
          onEdit={handleEdit}
          onDelete={handleDelete}
          onStartSession={handleStart}
          onMove={handleMove}
          onOpenShared={openShared}
          onMoveShared={(task, status) => void shared.move(task, status)}
        />
      )}

      {opened && shared.account && (
        <SharedTaskDialog account={shared.account} task={opened} close={() => openShared(undefined)} />
      )}

      {/* GitHub sync dialogs — one mount each, driven by the sync store's
          `dialog`. LinkRepoDialog is the exception: it refetches the project's
          remotes on mount, so it is gated here rather than self-gated. */}
      <TasksBoardGitHubDialogs />
    </div>
  );
}

/** Split out purely to keep the component body's line count down. */
function TasksBoardGitHubDialogs(): React.ReactElement {
  const dialog = useGitHubSyncStore((s) => s.dialog);
  return (
    <>
      {dialog?.kind === 'link' && <LinkRepoDialog />}
      <ImportIssuesDialog />
      <PublishTaskDialog />
      <SyncReportDialog />
      <UpdateTokenDialog />
    </>
  );
}
