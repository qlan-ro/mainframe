/**
 * TasksSidebarList — the sidebar's Tasks view: "New task", then the tasks the
 * board shows, under the board's filter, in three groups with Done collapsed.
 * Its lines stand level with the board's: New task with the board's own, and
 * the first group with the first card.
 * As on the board, shared tasks come first. A row opens its task, and Start
 * opens a session in the row's own project.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { StateRow } from '@/features/shared/StateRow';
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, ListPlus, Users } from 'lucide-react';
import { SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { CountBadge } from '@/components/ui/count-badge';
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
import { SidebarRow, StatusGlyph, nextTodoStatus } from './SidebarRow';
import { TaskSidebarRow } from './TaskSidebarRow';
import { useHeldPlaces } from './use-held-places';

const GROUPS: { status: Todo['status']; collapsedByDefault: boolean }[] = [
  { status: 'in_progress', collapsedByDefault: false },
  { status: 'open', collapsedByDefault: false },
  { status: 'done', collapsedByDefault: true },
];

/** Opens the form for a new task in the project the page shows. */
function NewTaskRow({ onClick }: { onClick: () => void }) {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton data-testid="tasks-sidebar-new" onClick={onClick}>
          <ListPlus />
          <FadeLabel className="flex-1">New task</FadeLabel>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function TaskGroup({
  status,
  count,
  open,
  onToggle,
  children,
}: {
  status: Todo['status'];
  count: number;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const label = STATUS_NAMES[status];
  return (
    <section data-testid={`tasks-sidebar-group-${label}`}>
      <button
        type="button"
        data-testid={`tasks-sidebar-group-toggle-${label}`}
        aria-expanded={open}
        onClick={onToggle}
        className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-body font-semibold text-foreground focus-visible:focus-line-inset"
      >
        <span aria-hidden className="grid w-4 shrink-0 place-items-center">
          <StatusGlyph status={status} />
        </span>
        <span className="flex flex-1 items-center gap-1.5">
          {label}
          <ChevronRight
            className={cn('size-3 text-muted-foreground transition-transform', open && 'rotate-90')}
            aria-hidden
          />
        </span>
        <CountBadge count={count} />
      </button>
      {open && children}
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

interface GroupRowsProps {
  port: number;
  tasks: PageTasks;
  places: ReturnType<typeof useHeldPlaces>;
  group: Todo['status'];
}

function GroupRows({ port, tasks, places, group }: GroupRowsProps) {
  const { projects, multi, shared, sharedShown, ownShown } = tasks;
  const move = useTodosStore((s) => s.move);
  const openEdit = useTasksModal((s) => s.openEdit);
  const openShared = useTasksModal((s) => s.openShared);
  const startSession = useStartTodoSession(port);
  return (
    <>
      {places.inGroup(sharedShown, sharedId, group).map((task) => (
        <SidebarRow
          key={task.issue.id}
          id={`shared-${task.issue.id}`}
          status={task.issue.status}
          title={task.issue.title}
          tail={<Users role="img" aria-label="Shared" className="size-3.5" />}
          project={multi ? { id: task.projectId, name: task.project.name } : undefined}
          onCycle={() => void shared.move(task, nextTodoStatus(task.issue.status))}
          onOpen={() => openShared({ task })}
        />
      ))}
      {places.inGroup(ownShown, ownId, group).map((todo) => (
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

const ownId = ({ id }: Todo) => id;
const sharedId = ({ issue }: PageTasks['sharedShown'][number]) => issue.id;

/** The groups that have tasks. A click holds them in place until the pointer leaves. */
function Groups({ port, tasks }: Pick<TaskListProps, 'port' | 'tasks'>) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(collapsedGroups);
  const places = useHeldPlaces([...tasks.sharedShown.map(({ issue }) => issue), ...newestFirst(tasks.ownShown)]);
  return (
    <div
      data-testid="tasks-sidebar-groups"
      className="flex flex-col gap-3"
      // The keyboard's click counts 0, and no pointer leaves after it.
      onClickCapture={(event) => event.detail > 0 && places.hold()}
      onMouseLeave={places.release}
    >
      {GROUPS.map(({ status }) => {
        const count = places.countOf(status);
        if (count === 0) return null;
        return (
          <TaskGroup
            key={status}
            status={status}
            count={count}
            open={!collapsed[status]}
            onToggle={() => setCollapsed((prev) => ({ ...prev, [status]: !prev[status] }))}
          >
            <GroupRows port={port} tasks={tasks} places={places} group={status} />
          </TaskGroup>
        );
      })}
    </div>
  );
}

function TaskList({ port, tasks, canAdd, onReload }: TaskListProps) {
  const { own, shared, ownShown, sharedShown } = tasks;
  const nothingShown = ownShown.length + sharedShown.length === 0;

  const none = own.todos.length + shared.tasks.length === 0;
  if (none && own.loading) {
    return (
      <div data-testid="tasks-sidebar-loading" className="px-2 py-3">
        <StateRow state="loading" message="Loading tasks…" onRetry={onReload} testId="tasks-sidebar-loading-retry" />
      </div>
    );
  }
  if (nothingShown && (own.error !== null || shared.failed)) {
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
  if (nothingShown) return <Note testId="tasks-sidebar-no-match">No tasks match.</Note>;
  return <Groups port={port} tasks={tasks} />;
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
      <SidebarHeader className="pt-1 pb-3">{newTask && <NewTaskRow onClick={newTask} />}</SidebarHeader>
      <SidebarScrollRegion>
        <div className="px-2">
          <TaskList port={port} tasks={tasks} canAdd={newTask !== null} onReload={reload} />
        </div>
      </SidebarScrollRegion>
    </>
  );
}
