import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';
import type { TodoStatus } from '@/lib/api/todos';
import { STATUS_NAMES } from '../task-names';
import { TaskProjectBadge } from '../TaskProjectBadge';

/** open → in progress → done → open. */
export function nextTodoStatus(status: TodoStatus): TodoStatus {
  return status === 'open' ? 'in_progress' : status === 'in_progress' ? 'done' : 'open';
}

function StatusGlyph({ status }: { status: TodoStatus }) {
  if (status === 'done') {
    return (
      <span className="flex size-3.5 items-center justify-center rounded-full bg-success text-primary-foreground">
        <Check size={9} strokeWidth={3} aria-hidden />
      </span>
    );
  }
  if (status === 'in_progress') {
    return (
      <span className="flex size-3.5 items-center justify-center rounded-full border-2 border-primary">
        <span className="size-1 rounded-full bg-primary" aria-hidden />
      </span>
    );
  }
  return <span className="size-3.5 rounded-full border-[1.5px] border-muted-foreground" />;
}

interface Props {
  /** Ends every test id of the row. */
  id: string | number;
  status: TodoStatus;
  title: string;
  /** Its number, or the mark of a shared task. */
  lead: ReactNode;
  /** Set only when the list has more than one project in it. */
  project?: Pick<Project, 'id' | 'name'>;
  onCycle: () => void;
  onOpen: () => void;
  /** Actions that show on hover. */
  children?: ReactNode;
}

/** One 36px task in the sidebar. Its status dot cycles open → in progress → done → open; the rest of it opens the task. */
export function SidebarRow({ id, status, title, lead, project, onCycle, onOpen, children }: Props) {
  return (
    <div
      data-testid={`tasks-sidebar-row-${id}`}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        onOpen();
      }}
      className="group flex h-9 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-sidebar-accent focus-visible:focus-line-inset"
    >
      <Hint label={`Status: ${STATUS_NAMES[status]} — click to cycle`}>
        <button
          type="button"
          data-testid={`tasks-sidebar-cycle-${id}`}
          aria-label={`Status: ${STATUS_NAMES[status]}. Click to cycle.`}
          onClick={(event) => {
            event.stopPropagation();
            onCycle();
          }}
          className="flex size-5 shrink-0 items-center justify-center rounded-full"
        >
          <StatusGlyph status={status} />
        </button>
      </Hint>
      {lead}
      {project != null && <TaskProjectBadge project={project} testId={`tasks-sidebar-row-project-${id}`} />}
      <FadeLabel className={cn('flex-1', status === 'done' ? 'text-muted-foreground line-through' : 'text-foreground')}>
        {title}
      </FadeLabel>
      {/* Hidden, not transparent: an invisible cluster would still take the title's width. */}
      {children && (
        <span className="hidden shrink-0 items-center gap-0.5 group-hover:flex group-focus-visible:flex group-has-focus-visible:flex">
          {children}
        </span>
      )}
    </div>
  );
}
