/**
 * TaskSidebarRow — one of this person's own tasks in the sidebar list: `#n` in
 * mono, and Start / Edit on hover. The row itself opens the edit modal.
 *
 * data-testid: tasks-sidebar-row-<n> / -cycle-<n> / -start-<n> / -edit-<n>.
 */
import { Pencil, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import type { Project } from '@qlan-ro/mainframe-types';
import type { Todo } from '@/lib/api/todos';
import { SidebarRow } from './SidebarRow';

interface TaskSidebarRowProps {
  todo: Todo;
  /** Set only when the list has more than one project in it. */
  project?: Project;
  onCycle: (todo: Todo) => void;
  onEdit: (todo: Todo) => void;
  onStart: (todo: Todo) => void;
}

export function TaskSidebarRow({ todo, project, onCycle, onEdit, onStart }: TaskSidebarRowProps) {
  const { number, status, title } = todo;
  return (
    <SidebarRow
      id={number}
      status={status}
      title={title}
      lead={<span className="w-8 shrink-0 font-mono text-xs text-accent-ink tabular-nums">#{number}</span>}
      project={project}
      onCycle={() => onCycle(todo)}
      onOpen={() => onEdit(todo)}
    >
      {status !== 'done' && (
        <Hint label="Start session">
          <Button
            variant="ghost"
            size="icon-xs"
            data-testid={`tasks-sidebar-start-${number}`}
            aria-label="Start session"
            className="text-accent-ink"
            onClick={(event) => {
              event.stopPropagation();
              onStart(todo);
            }}
          >
            <Play />
          </Button>
        </Hint>
      )}
      <Hint label="Edit task">
        <Button
          variant="ghost"
          size="icon-xs"
          data-testid={`tasks-sidebar-edit-${number}`}
          aria-label="Edit task"
          className="text-muted-foreground"
          onClick={(event) => {
            event.stopPropagation();
            onEdit(todo);
          }}
        >
          <Pencil />
        </Button>
      </Hint>
    </SidebarRow>
  );
}
