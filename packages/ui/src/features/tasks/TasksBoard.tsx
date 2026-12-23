/**
 * TasksBoard — the Tasks board, filling the body while `sidebarView` is
 * 'tasks' (D1): this person's own tasks of every project on this worker and
 * the tasks of every shared project, narrowed by the filter bar.
 *
 * The app's header names the view and each column counts its tasks, so the
 * board has no title row. GitHub sync belongs to one repo, so its control
 * shows in the filter bar once the filter (or the worker) leaves a single
 * project. "New task" is in the sidebar list.
 *
 * The board loads every project's bucket itself; the sidebar list does too,
 * and the store's per-project sequence guard keeps the two safe. The edit
 * modal is `TasksModalHost`'s, opened through `useTasksModal.openEdit`.
 *
 * data-testid="tasks-board".
 */
import React from 'react';
import { LoadError } from '@/features/settings/panes/shared/LoadState';
import { useProjects } from '@/features/sessions/use-projects';
import { useMergedTodos, useTodosStore } from './use-todos-store';
import { extractAllLabels, hasActiveFilters, inProjects, matchesFilters, NO_FILTERS, sortTodos } from './todos-filters';
import { SharedTaskDialog } from './shared/SharedTaskDialog';
import { filterShared, useSharedTasks, type SharedTask } from './shared/use-shared-tasks';
import { refreshCloud } from '../cloud/workspace';
import { confirmDeleteTask } from './confirm-delete-task';
import { TasksEmpty } from './TasksEmpty';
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
}

export function TasksBoard({ port, projectIds, onStartSession }: Props): React.ReactElement {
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

  function retryAll() {
    reload();
    if (shared.failed) void refreshCloud();
  }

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
  const sharedShown = filterShared(shared.tasks, filters);
  const nothingShown = filtered.length + sharedShown.length === 0;
  const hidden = all.length + shared.tasks.length > 0;
  const empty = todos.length === 0 && !shared.tasks.some((t) => inProjects(t.projectId, filters));

  const nothingLoaded = error !== null && empty;

  function handleEdit(todo: Todo) {
    openEdit({ projectId: todo.project_id, todoId: todo.id });
  }

  async function handleDelete(id: string) {
    const todo = todos.find((t) => t.id === id);
    if (todo && (await confirmDeleteTask(todo))) void remove(port, id, todo.project_id);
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
      >
        {singleProjectId != null && <GitHubSyncControl />}
      </TasksFilterBar>
      {!nothingLoaded && <TasksLoadError own={error !== null} shared={shared.failed} retry={reload} />}

      {/* Body — only blank to the loading state on the first load (no todos
          yet for ANY project in scope); a refetch (e.g. reopening the modal)
          keeps the previous list rendered. */}
      {loading && empty ? (
        <div
          data-testid="tasks-board-loading"
          className="flex-1 flex items-center justify-center text-xs text-muted-foreground"
        >
          Loading tasks…
        </div>
      ) : nothingLoaded ? (
        <div className="flex flex-1 items-center justify-center">
          <LoadError message="Couldn’t load tasks." onRetry={retryAll} testId="tasks-board-retry" />
        </div>
      ) : nothingShown && error === null && !shared.failed ? (
        <TasksEmpty projectIds={projectIds} filtered={hidden} onClearFilters={() => setFilters(NO_FILTERS)} />
      ) : (
        <TaskBoardView
          port={port}
          todos={filtered}
          shared={sharedShown}
          filtersActive={hasActiveFilters(filters)}
          incomplete={error !== null || shared.failed}
          projects={projects}
          multi={options.length > 1 && filters.projects.length !== 1}
          onEdit={handleEdit}
          onDelete={(id) => void handleDelete(id)}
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
