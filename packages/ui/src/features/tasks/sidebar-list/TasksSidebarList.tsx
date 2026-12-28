/**
 * TasksSidebarList — the sidebar's Tasks view: "New task", then the tasks the
 * board shows, under the board's filter, in three groups with Done collapsed.
 * As on the board, shared tasks come first. A row opens its task, and Start
 * opens a session in the row's own project.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { StateRow } from '@/features/shared/StateRow';
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, ListPlus, Plus, Users } from 'lucide-react';
import { SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import type { Todo } from '@/lib/api/todos';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { SidebarScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { refreshCloud } from '../../cloud/workspace';
import { useStartTodoSession } from '../use-start-todo-session';
import { useNewTask } from '../use-new-task';
import { useTasksModal } from '../use-tasks-modal';
import { usePageTasks } from '../use-page-tasks';
import { useTodosStore } from '../use-todos-store';
import { newestFirst } from '../todos-filters';
import { useTasksProjects } from '../use-tasks-projects';
import { STATUS_NAMES } from '../task-names';
import { SidebarRow, nextTodoStatus } from './SidebarRow';
import { TaskSidebarRow } from './TaskSidebarRow';

const GROUPS: { status: Todo['status']; collapsedByDefault: boolean }[] = [
  { status: 'in_progress', collapsedByDefault: false },
  { status: 'open', collapsedByDefault: false },
  { status: 'done', collapsedByDefault: true },
];

/** The "New task" row under the header — ONE CLICK, always; mirrors Chats'
 *  "New session" row (SessionSidebar.tsx) exactly. Opens the shared create
 *  form of the project the page shows. */
function NewTaskRow({ onClick }: { onClick: () => void }) {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        {/* `pl-1`: lines up with "Tasks", same as Chats' "New session" row. */}
        <SidebarMenuButton className="pl-1" data-testid="tasks-sidebar-new" onClick={onClick}>
          <ListPlus />
          <FadeLabel className="flex-1">New task</FadeLabel>
          <Plus aria-hidden className="shrink-0 text-muted-foreground" />
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function TaskGroup({
  label,
  count,
  open,
  onToggle,
  children,
}: {
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section data-testid={`tasks-sidebar-group-${label}`}>
      <button
        type="button"
        data-testid={`tasks-sidebar-group-toggle-${label}`}
        aria-expanded={open}
        onClick={onToggle}
        className="flex h-7 w-full items-center gap-1 px-2 text-xs font-semibold text-muted-foreground"
      >
        <ChevronRight className={cn('size-3 transition-transform', open && 'rotate-90')} aria-hidden />
        <FadeLabel className="flex-1 text-left">{label}</FadeLabel>
        <span className="tabular-nums">{count}</span>
      </button>
      {open && <div className="flex flex-col gap-0.5">{children}</div>}
    </section>
  );
}

type PageTasks = ReturnType<typeof usePageTasks>;

function Note({ testId, children }: { testId: string; children: string }) {
  return (
    <div data-testid={testId} className="px-2 py-6 text-center text-xs text-muted-foreground">
      {children}
    </div>
  );
}

interface TaskListProps {
  port: number;
  tasks: PageTasks;
  /** Whether New task stands above the list, which then needs no words for having no tasks. */
  canAdd: boolean;
  onReload: () => void;
}

function GroupRows({ port, tasks, status }: { port: number; tasks: PageTasks; status: Todo['status'] }) {
  const { projects, multi, shared, sharedShown, ownShown } = tasks;
  const move = useTodosStore((s) => s.move);
  const openEdit = useTasksModal((s) => s.openEdit);
  const openShared = useTasksModal((s) => s.openShared);
  const startSession = useStartTodoSession(port);
  return (
    <>
      {sharedShown.map(
        (task) =>
          task.issue.status === status && (
            <SidebarRow
              key={task.issue.id}
              id={`shared-${task.issue.id}`}
              status={status}
              title={task.issue.title}
              lead={
                <span className={cn('flex shrink-0', ownShown.length > 0 && 'w-8')}>
                  <Users role="img" aria-label="Shared" className="size-3.5 text-muted-foreground" />
                </span>
              }
              project={multi ? { id: task.projectId, name: task.project.name } : undefined}
              onCycle={() => void shared.move(task, nextTodoStatus(status))}
              onOpen={() => openShared({ task })}
            />
          ),
      )}
      {newestFirst(ownShown.filter((todo) => todo.status === status)).map((todo) => (
        <TaskSidebarRow
          key={todo.id}
          todo={todo}
          project={multi ? projects.find((p) => p.id === todo.project_id) : undefined}
          onCycle={(t) => void move(port, t.id, nextTodoStatus(t.status), t.project_id)}
          onEdit={(t) => openEdit({ projectId: t.project_id, todoId: t.id })}
          onStart={(t) => void startSession(t.id, t.project_id)}
        />
      ))}
    </>
  );
}

const collapsedGroups = () => Object.fromEntries(GROUPS.map((g) => [g.status, g.collapsedByDefault]));

function TaskList({ port, tasks, canAdd, onReload }: TaskListProps) {
  const { own, shared, ownShown, sharedShown } = tasks;
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(collapsedGroups);
  const statuses = [...ownShown.map((todo) => todo.status), ...sharedShown.map(({ issue }) => issue.status)];

  const none = own.todos.length + shared.tasks.length === 0;
  if (none && own.loading) {
    return (
      <div data-testid="tasks-sidebar-loading" className="px-2 py-3">
        <StateRow state="loading" message="Loading tasks…" onRetry={onReload} testId="tasks-sidebar-loading-retry" />
      </div>
    );
  }
  if (statuses.length === 0 && (own.error !== null || shared.failed)) {
    const retry = () => {
      if (own.error !== null) onReload();
      if (shared.failed) void refreshCloud();
    };
    return (
      <div className="px-2 py-3">
        <StateRow
          state="failed"
          message={none ? 'Couldn’t load tasks' : 'Couldn’t load every task'}
          reason={own.error !== null ? 'the worker didn’t answer' : 'Mainframe Cloud didn’t answer'}
          onRetry={retry}
          testId="tasks-sidebar-retry"
        />
      </div>
    );
  }
  if (none) return canAdd ? null : <Note testId="tasks-sidebar-empty">No tasks yet.</Note>;
  if (statuses.length === 0) return <Note testId="tasks-sidebar-no-match">No tasks match.</Note>;
  return (
    <div className="flex flex-col gap-1">
      {GROUPS.map(({ status }) => {
        const count = statuses.filter((s) => s === status).length;
        if (count === 0) return null;
        return (
          <TaskGroup
            key={status}
            label={STATUS_NAMES[status]}
            count={count}
            open={!collapsed[status]}
            onToggle={() => setCollapsed((prev) => ({ ...prev, [status]: !prev[status] }))}
          >
            <GroupRows port={port} tasks={tasks} status={status} />
          </TaskGroup>
        );
      })}
    </div>
  );
}

export function TasksSidebarList() {
  const port = useDaemonPort();
  const projectIds = useTasksProjects();
  const tasks = usePageTasks(projectIds);
  const newTask = useNewTask(projectIds, tasks.filters);
  const load = useTodosStore((s) => s.load);

  const reload = useCallback(() => {
    for (const id of projectIds) void load(port, id);
  }, [port, projectIds, load]);
  useEffect(reload, [reload]);

  return (
    <>
      <SidebarHeader className="gap-3">
        <div className="flex h-9 items-center pl-1">
          <span className="text-base font-semibold">Tasks</span>
        </div>
        {newTask && <NewTaskRow onClick={newTask} />}
      </SidebarHeader>
      <SidebarScrollRegion>
        <div className="px-2">
          <TaskList port={port} tasks={tasks} canAdd={newTask !== null} onReload={reload} />
        </div>
      </SidebarScrollRegion>
    </>
  );
}
