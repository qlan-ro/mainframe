/**
 * TaskColumn — a single kanban column for the Tasks board view.
 *
 * Renders one status bucket: shared projects' tasks, then the person's own.
 * Accepts drag-over / drop events and calls onDrop with the dragged card's id.
 *
 * A column has no panel of its own: the cards stand on the board's grey page.
 *
 * data-testid="tasks-column-${status}".
 */
import React, { useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { CountBadge } from '@/components/ui/count-badge';
import { SharedTaskCard } from './shared/SharedTaskCard';
import type { SharedTask } from './shared/use-shared-tasks';
import { TaskCard } from './TaskCard';
import { STATUS_NAMES } from './task-names';
import type { Todo, TodoStatus } from '@/lib/api/todos';

interface Props {
  entry?: React.ReactNode;
  status: TodoStatus;
  todos: Todo[];
  shared?: readonly SharedTask[];
  filtersActive?: boolean;
  onClearFilters?: () => void;
  /** Some tasks did not load, so neither a count nor "Nothing here" would be true. */
  incomplete?: boolean;
  /** Only needed when `multi` is true — resolves each card's project avatar. */
  projects?: Project[];
  multi?: boolean;
  onDrop: (id: string, status: TodoStatus) => void;
  onOpenShared: (task: SharedTask) => void;
  onEdit: (todo: Todo) => void;
  onDelete: (id: string) => void;
  onStartSession: (todo: Todo) => void;
}

export function TaskColumn({
  entry,
  status,
  todos,
  shared = [],
  filtersActive,
  onClearFilters,
  incomplete,
  projects = [],
  multi = false,
  onDrop,
  onOpenShared,
  onEdit,
  onDelete,
  onStartSession,
}: Props): React.ReactElement {
  const [dragOver, setDragOver] = useState(false);

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(true);
  };

  const handleDragLeave = () => setDragOver(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const id = e.dataTransfer.getData('todo-id');
    if (id) onDrop(id, status);
  };

  return (
    <div
      data-testid={`tasks-column-${status}`}
      className={cn(
        'flex flex-col min-h-0 rounded-lg transition-colors',
        dragOver && 'bg-sidebar-selection ring-1 ring-inset ring-primary',
      )}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="flex h-10 shrink-0 items-center gap-2 px-2">
        <h2 className="text-body font-semibold text-foreground">{STATUS_NAMES[status]}</h2>
        {!incomplete && <CountBadge count={shared.length + todos.length} />}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-5">
        {entry}
        {shared.map((task) => (
          <SharedTaskCard onMove={onDrop} key={task.issue.id} task={task} multi={multi} onOpen={onOpenShared} />
        ))}
        {todos.map((todo) => (
          <TaskCard
            key={todo.id}
            todo={todo}
            project={multi ? projects.find((p) => p.id === todo.project_id) : undefined}
            onMove={onDrop}
            onEdit={onEdit}
            onDelete={onDelete}
            onStartSession={onStartSession}
          />
        ))}
        {shared.length + todos.length === 0 && (dragOver || (!incomplete && (!entry || filtersActive))) && (
          <div
            data-testid={`tasks-column-${status}-empty`}
            className="flex min-h-[70px] shrink-0 items-center justify-between gap-2 rounded-md bg-foreground/5 px-3 text-body text-muted-foreground"
          >
            {dragOver ? 'Drop here' : filtersActive ? 'No matches' : 'Nothing here'}
            {onClearFilters && !dragOver && (
              <Button size="xs" variant="outline" data-testid="tasks-empty-clear" onClick={onClearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
