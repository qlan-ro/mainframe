/**
 * TaskBoardView — 3-column kanban board (open / in_progress / done).
 *
 * Receives todos and handlers from TasksBoard; no data loading here. A drop
 * moves the todo using ITS OWN project (multi-project Tasks — the board no
 * longer has a single `projectId` of its own to fall back on).
 */
import React from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import type { Todo, TodoStatus } from '@/lib/api/todos';
import type { SharedTask } from './shared/use-shared-tasks';
import { TaskColumn } from './TaskColumn';

const COLUMNS: TodoStatus[] = ['open', 'in_progress', 'done'];

interface Props {
  entry?: React.ReactNode;
  port: number;
  todos: Todo[];
  shared?: readonly SharedTask[];
  filtersActive?: boolean;
  /** Set when the filters hide every task there is. */
  onClearFilters?: () => void;
  /** Some tasks did not load: the columns show no counts and do not claim to be empty. */
  incomplete?: boolean;
  /** Only needed when `multi` is true — resolves each card's project avatar. */
  projects?: Project[];
  /** More than one project in scope — shows each card's project avatar. */
  multi?: boolean;
  onEdit: (todo: Todo) => void;
  onDelete: (id: string) => void;
  onStartSession: (todo: Todo) => void;
  onMove: (port: number, id: string, status: TodoStatus, projectId: string) => void;
  onOpenShared: (task: SharedTask) => void;
  onMoveShared: (task: SharedTask, status: TodoStatus) => void;
}

export function TaskBoardView({
  entry,
  port,
  todos,
  shared = [],
  filtersActive,
  onClearFilters,
  incomplete,
  projects = [],
  multi = false,
  onEdit,
  onDelete,
  onStartSession,
  onMove,
  onOpenShared,
  onMoveShared,
}: Props): React.ReactElement {
  function handleDrop(id: string, status: TodoStatus) {
    const task = shared.find(({ issue }) => issue.id === id);
    if (task) return onMoveShared(task, status);
    const todo = todos.find((t) => t.id === id);
    if (!todo || todo.status === status) return;
    void onMove(port, todo.id, status, todo.project_id);
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[repeat(3,minmax(14rem,1fr))] gap-px overflow-auto bg-border">
      {COLUMNS.map((status) => (
        <TaskColumn
          entry={status === 'open' ? entry : undefined}
          key={status}
          status={status}
          todos={todos.filter((t) => t.status === status)}
          shared={shared.filter(({ issue }) => issue.status === status)}
          filtersActive={filtersActive}
          onClearFilters={status === 'open' ? onClearFilters : undefined}
          incomplete={incomplete}
          projects={projects}
          multi={multi}
          onDrop={handleDrop}
          onOpenShared={onOpenShared}
          onEdit={onEdit}
          onDelete={onDelete}
          onStartSession={onStartSession}
        />
      ))}
    </div>
  );
}
