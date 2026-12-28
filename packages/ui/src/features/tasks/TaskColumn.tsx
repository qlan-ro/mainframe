/**
 * TaskColumn — a single kanban column for the Tasks board view.
 *
 * Renders one status bucket: shared projects' tasks, then the person's own.
 * Accepts drag-over / drop events and calls onDrop with the dragged card's id.
 *
 * Lane ground is `bg-background` — the board lives in the BODY now (it used
 * to be a dialog, ground `bg-card`/`bg-popover`), so a lane painted `bg-muted`
 * read lighter than the body in dark mode while the card (`bg-background`)
 * matched it exactly — cards looked sunk into the lanes instead of lifted.
 * `TaskBoardView`'s `gap-px bg-border` grid now reads as hairline lane
 * separators against that shared ground, and `TaskCard`'s own `bg-card` +
 * shadow does the actual lifting.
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
        'flex flex-col min-h-0 rounded-md transition-colors',
        dragOver ? 'bg-sidebar-selection ring-1 ring-inset ring-primary' : 'bg-background',
      )}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Column header — chip sits adjacent to the label at a 7px gap, not
          right-aligned (design: 12-todos.jsx:617, finding 9.15). */}
      <div className="flex shrink-0 items-center gap-[7px] px-3.5 pb-4 pt-2.5">
        <span className="text-xs font-medium text-muted-foreground">{STATUS_NAMES[status]}</span>
        {!incomplete && <CountBadge count={shared.length + todos.length} />}
      </div>

      {/* Cards — 9px gap per design (12-todos.jsx:621, finding 9.14). Grid's
          default stretch alignment (see TaskBoardView) equalizes column
          heights once the modal itself has a min-height, so no per-column
          min-height is needed here. */}
      <div className="flex min-h-0 flex-1 flex-col gap-[9px] overflow-y-auto px-3.5 pb-5">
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
            className="flex-1 flex flex-col gap-2 items-center justify-center text-xs text-muted-foreground py-6 border border-dashed border-border rounded-md min-h-[72px]"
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
