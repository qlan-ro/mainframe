/**
 * TasksSection — the project's active tasks: the shared ones, then this
 * person's own, each newest first. It owns the project-scoped todos load; the store's own sequence guard makes the board's
 * loader harmless rather than racy.
 *
 * Reminder-style entry: the first row IS the create input — type a title,
 * Enter adds the task and keeps focus for the next one (`useQuickAddTodo`,
 * shared with the sidebar Tasks list). Rows open the ONE task edit modal
 * (`useTasksModal.openEdit`, mounted in `TasksModalHost`). Away without an active project.
 */
import { FieldMessage } from '@/components/ui/field-feedback';
import { useEffect, useState } from 'react';
import { Paperclip, Plus, X } from 'lucide-react';
import { StateRow } from '@/features/shared/StateRow';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useTodosStore, selectProjectTodos, type TodosEntry } from '@/features/tasks/use-todos-store';
import { useTasksModal } from '@/features/tasks/use-tasks-modal';
import { useQuickAddTodo } from '@/features/tasks/use-quick-add-todo';
import { filterShared, useSharedTasks } from '@/features/tasks/shared/use-shared-tasks';
import { newestFirst, NO_FILTERS } from '@/features/tasks/todos-filters';
import { PanelNote, PanelRow, PanelSection, ShowAllRow } from './PanelSection';

/** The newest tasks; the rest wait behind Show all. */
const TASKS_SHOWN = 5;

function AttachmentCountChip({ count, onClear }: { count: number; onClear: () => void }) {
  return (
    <span
      data-testid="session-panel-tasks-attachments"
      className="inline-flex h-[18px] w-fit items-center gap-1 rounded-full bg-muted pr-0.5 pl-1.5 text-xs text-muted-foreground"
    >
      <Paperclip size={10} aria-hidden />
      {count} attachment{count === 1 ? '' : 's'}
      <button
        type="button"
        data-testid="session-panel-tasks-attachments-clear"
        aria-label="Discard attachments"
        onClick={onClear}
        className="flex size-4 items-center justify-center rounded-full transition-colors hover:bg-foreground/10 hover:text-foreground"
      >
        <X size={9} aria-hidden />
      </button>
    </span>
  );
}

/** The row can be the last one in view, with the message below the edge. */
const bringIntoView = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' });

/** The reminder-style first row: type, Enter, task exists, focus stays. */
function QuickAddRow({ port, projectId }: { port: number; projectId: string }) {
  const quick = useQuickAddTodo(port, projectId);

  // The row reads exactly like its sibling task rows: no input box. Focus is a
  // quiet wash and the focus line on the whole row, so the input opts out of
  // the fallback line with data-noring.
  return (
    <div className="mx-2 flex min-h-7 flex-col justify-center gap-1 rounded-lg px-2 py-1 transition-colors focus-within:bg-foreground/5 has-[input:focus-visible]:focus-line-inset">
      <div className="flex w-full items-center gap-2">
        <input
          ref={quick.inputRef}
          data-testid="session-panel-tasks-new"
          data-noring
          value={quick.draft}
          disabled={quick.adding}
          readOnly={quick.saved}
          onChange={(event) => quick.setDraft(event.target.value)}
          onPaste={quick.onPaste}
          onKeyDown={quick.onKeyDown}
          aria-label="New task"
          placeholder="New task"
          className="min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 text-body text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50"
        />
        <Plus aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </div>
      {quick.pending.length > 0 && <AttachmentCountChip count={quick.pending.length} onClear={quick.clearPending} />}
      {quick.error && (
        <div ref={bringIntoView} data-testid="session-panel-tasks-error">
          <FieldMessage error={quick.error} />
        </div>
      )}
    </div>
  );
}

function LoadStatus({ entry, empty, onRetry }: { entry: TodosEntry; empty: boolean; onRetry: () => void }) {
  if (entry.error !== null) {
    return (
      <div className="px-4 py-1">
        <StateRow
          state="failed"
          message="Couldn’t load the tasks"
          reason={entry.error}
          onRetry={onRetry}
          testId="session-panel-tasks-retry"
        />
      </div>
    );
  }
  if (!empty || entry.loaded) return null;
  return (
    <PanelNote data-testid="session-panel-tasks-loading">
      <StateRow state="loading" message="Loading tasks…" onRetry={onRetry} testId="session-panel-tasks-retry" />
    </PanelNote>
  );
}

/** What is still to do in the project. A shared task says who has it, the person's own its number. */
function useOpenTasks(projectId: string | null | undefined, entry: TodosEntry) {
  const openEdit = useTasksModal((s) => s.openEdit);
  const openShared = useTasksModal((s) => s.openShared);
  const { tasks } = useSharedTasks();
  if (projectId == null) return [];
  const shared = filterShared(tasks, { ...NO_FILTERS, projects: [projectId] })
    .filter(({ issue }) => issue.status !== 'done')
    .map((task) => ({
      id: `shared-${task.issue.id}`,
      title: task.issue.title,
      value: task.assignee,
      open: () => openShared({ task }),
    }));
  const own = newestFirst(entry.todos.filter((t) => t.status !== 'done')).map((todo) => ({
    id: `${todo.number}`,
    title: todo.title,
    value: `#${todo.number}`,
    open: () => openEdit({ projectId, todoId: todo.id }),
  }));
  return [...shared, ...own];
}

export function TasksSection() {
  const { projectId } = useActiveIdentity();
  const port = useDaemonPort();
  const load = useTodosStore((s) => s.load);
  // The card follows the active session while the Kanban modal follows its own
  // scope, so it reads its project's bucket rather than a shared list.
  const entry = useTodosStore(selectProjectTodos(projectId ?? null));

  useEffect(() => {
    if (projectId != null) void load(port, projectId);
  }, [port, projectId, load]);

  const active = useOpenTasks(projectId, entry);
  const [expandedIn, setExpandedIn] = useState<string>();
  const all = projectId != null && expandedIn === projectId;

  if (projectId == null) return null;
  return (
    <PanelSection section="tasks" data-testid="session-panel-card-tasks">
      <QuickAddRow key={projectId} port={port} projectId={projectId} />
      <LoadStatus entry={entry} empty={active.length === 0} onRetry={() => void load(port, projectId)} />
      {(all ? active : active.slice(0, TASKS_SHOWN)).map((task) => (
        <PanelRow
          key={task.id}
          data-testid={`session-panel-task-row-${task.id}`}
          onClick={task.open}
          label={task.title}
          value={task.value}
        />
      ))}
      {active.length > TASKS_SHOWN && (
        <ShowAllRow
          testId="session-panel-tasks-all"
          count={active.length}
          all={all}
          onToggle={() => setExpandedIn(all ? undefined : projectId)}
        />
      )}
    </PanelSection>
  );
}
