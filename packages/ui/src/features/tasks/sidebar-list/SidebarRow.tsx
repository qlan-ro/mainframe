import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { onFirstClick } from '@/lib/first-click';
import { cn } from '@/lib/utils';
import type { TodoStatus } from '@/lib/api/todos';
import { STATUS_NAMES } from '../task-names';
import { ProjectAvatar } from '@/features/sessions/ProjectAvatar';
import { useProjectColors } from '@/features/sessions/sidebar/project-color';

/** open → in progress → done → open. */
export function nextTodoStatus(status: TodoStatus): TodoStatus {
  return status === 'open' ? 'in_progress' : status === 'in_progress' ? 'done' : 'open';
}

export function StatusGlyph({ status }: { status: TodoStatus }) {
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
  /** Its number, or the mark of a shared task, at the right end. The actions take its place. */
  tail: ReactNode;
  /** Set only when the list has more than one project in it. */
  project?: Pick<Project, 'id' | 'name'>;
  onCycle: () => void;
  onOpen: () => void;
  children?: ReactNode;
}

/** The project's mark. The ring takes its place under the pointer or the keyboard, and a click moves the task on. */
function StatusButton({ id, status, project, onCycle }: Pick<Props, 'id' | 'status' | 'project' | 'onCycle'>) {
  const colorOf = useProjectColors();
  const label = `Status: ${STATUS_NAMES[status]}`;
  return (
    <Hint label={[project?.name, `${label} — click to cycle`].filter(Boolean).join(' · ')}>
      <button
        type="button"
        data-testid={`tasks-sidebar-cycle-${id}`}
        aria-label={`${label}. Click to cycle.`}
        onClick={(event) => {
          event.stopPropagation();
          onFirstClick(onCycle)(event);
        }}
        className="group/ring relative -my-1 -ml-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md focus-visible:focus-line-inset"
      >
        {project && (
          <span
            data-testid={`tasks-sidebar-row-project-${id}`}
            className="inline-flex group-hover/ring:invisible group-focus-visible/ring:invisible"
          >
            <ProjectAvatar name={project.name} color={colorOf(project.id)} size={16} />
          </span>
        )}
        <span
          aria-hidden
          className={cn(
            'invisible absolute grid group-hover/ring:visible group-focus-visible/ring:visible',
            !project && 'group-hover:visible',
          )}
        >
          <StatusGlyph status={status} />
        </span>
      </button>
    </Hint>
  );
}

/** One task in the sidebar. A click opens it, except on the mark at its start, which moves it open → in progress → done → open. */
export function SidebarRow({ id, status, title, tail, project, onCycle, onOpen, children }: Props) {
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
      className="group flex h-7 w-full cursor-pointer items-center rounded-md px-2 text-sm hover:bg-sidebar-accent focus-visible:focus-line-inset"
    >
      <StatusButton id={id} status={status} project={project} onCycle={onCycle} />
      <FadeLabel
        className={cn('ml-0.5 flex-1', status === 'done' ? 'text-muted-foreground line-through' : 'text-foreground')}
      >
        {title}
      </FadeLabel>
      <span
        className={cn(
          'ml-2 shrink-0 text-xs text-muted-foreground tabular-nums',
          children && 'group-hover:hidden group-focus-visible:hidden group-has-focus-visible:hidden',
        )}
      >
        {tail}
      </span>
      {/* Hidden, not transparent: an invisible cluster would still take the title's width. */}
      {children && (
        <span className="ml-2 hidden shrink-0 items-center gap-0.5 group-hover:flex group-focus-visible:flex group-has-focus-visible:flex">
          {children}
        </span>
      )}
    </div>
  );
}
