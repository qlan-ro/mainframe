import { IssueMenu } from './IssueMenu';
import type { TodoStatus } from '@/lib/api/todos';
import { useState } from 'react';
import { IssueSession } from './IssueSession';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';
import { relativeTime } from '../relative-time';
import { TaskProjectBadge } from '../TaskProjectBadge';
import type { SharedTask } from './use-shared-tasks';

interface Props {
  task: SharedTask;
  /** More than one project on the board, so the card says which is its own. */
  multi: boolean;
  onMove: (id: string, status: TodoStatus) => void;
  onOpen: (task: SharedTask) => void;
}

/** A shared project's task on the board. It opens where the team discusses it. */
export function SharedTaskCard({ task, multi, onOpen, onMove }: Props) {
  const [menu, onMenu] = useState(false);
  const [dragging, setDragging] = useState(false);
  const { issue, project, projectId, assignee } = task;
  const testId = `tasks-shared-${issue.id}`;
  return (
    <div
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onOpen(task);
        }
      }}
      data-testid={testId}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(true);
      }}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData('todo-id', issue.id);
        setDragging(true);
      }}
      onDragEnd={() => setDragging(false)}
      onClick={() => onOpen(task)}
      className={cn(
        'group flex shrink-0 cursor-pointer flex-col gap-1.5 rounded-md border-[0.5px] border-border bg-card px-[11px] py-[10px] text-left shadow-xs',
        'transition-colors hover:border-border/80 focus-visible:focus-line-inset',
        dragging && 'opacity-50',
      )}
    >
      <span className="flex w-full min-w-0 items-start gap-1.5">
        {multi && (
          <span className="mt-0.5 inline-flex">
            <TaskProjectBadge project={{ id: projectId, name: project.name }} testId={`${testId}-project`} />
          </span>
        )}
        <span
          className={cn(
            'truncate min-w-0 flex-1 text-sm leading-snug font-semibold',
            issue.status === 'done' ? 'text-muted-foreground line-through' : 'text-foreground',
          )}
        >
          {issue.title}
        </span>
      </span>
      <span className="flex w-full min-w-0 items-center gap-2 text-xs text-muted-foreground">
        <FadeLabel className="flex-1">{assignee}</FadeLabel>
        <IssueSession project={project} issue={issue} />
        <IssueMenu menu={menu} onMenu={onMenu} task={task} onMove={onMove} />
        <Hint label={`Updated ${new Date(issue.updatedAt).toLocaleDateString()}`}>
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap group-hover:hidden group-focus-within:hidden">
            {relativeTime(issue.updatedAt)}
          </span>
        </Hint>
      </span>
    </div>
  );
}
