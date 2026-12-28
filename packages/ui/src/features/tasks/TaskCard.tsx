import React from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';

import type { Project } from '@qlan-ro/mainframe-types';
import type { Todo, TodoStatus } from '@/lib/api/todos';
import { TaskCardActions } from './TaskCardActions';
import { PRIORITY_NAMES, RESOLUTION_NAMES, TYPE_NAMES } from './task-names';
import { TaskProjectBadge } from './TaskProjectBadge';
import { PairGlyph } from './github/PairGlyph';
import { useGitHubSyncStore } from './github/use-github-sync-store';

interface Props {
  todo: Todo;
  attachmentCount?: number;
  /** Set only when Tasks has more than one project in scope — renders the
   *  card's project avatar; omitted (incl. single-project) renders none. */
  project?: Project;
  onMove?: (id: string, status: TodoStatus) => void;
  onEdit: (todo: Todo) => void;
  onDelete: (id: string) => void;
  onStartSession: (todo: Todo) => void;
}

export const TaskCard = React.memo(function TaskCard({
  todo,
  attachmentCount,
  project,
  onMove,
  onEdit,
  onDelete,
  onStartSession,
}: Props): React.ReactElement {
  const [menu, onMenu] = React.useState(false);
  const [isDragging, setIsDragging] = React.useState(false);
  const linked = useGitHubSyncStore((s) => s.link !== null);

  const handleDragEnd = () => setIsDragging(false);

  return (
    <div
      data-testid={`tasks-card-${todo.number}`}
      role="button"
      tabIndex={0}
      draggable
      onDragStart={(e) => {
        dragCard(todo, e);
        setIsDragging(true);
      }}
      onDragEnd={handleDragEnd}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(true);
      }}
      onClick={() => onEdit(todo)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        onEdit(todo);
      }}
      className={cn(
        'group flex cursor-pointer flex-col gap-1.5 rounded-md border-[0.5px] border-border bg-card shadow-xs px-[11px] py-[10px]',
        'transition-colors hover:border-border/80 focus-visible:focus-line-inset',
        isDragging && 'opacity-50',
      )}
    >
      <FadeLabel className={cn('text-sm font-medium', todo.status === 'done' && 'line-through text-muted-foreground')}>
        {todo.title}
      </FadeLabel>
      <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <span className="shrink-0 text-accent-ink tabular-nums">#{todo.number}</span>
        {project && <TaskProjectBadge project={project} testId={`tasks-card-project-${todo.number}`} />}
        <TaskFacts todo={todo} attachmentCount={attachmentCount} />
        {linked && <PairGlyph todo={todo} />}
        <TaskCardActions {...{ todo, menu, onMenu, onMove, onDelete, onStartSession }} />
      </div>
    </div>
  );
});

function TaskFacts({ todo, attachmentCount }: Pick<Props, 'todo' | 'attachmentCount'>) {
  const { type, priority, resolution, labels, dependencies } = todo;
  const urgent = !resolution && (priority === 'high' || priority === 'critical');
  const facts = [
    resolution ? RESOLUTION_NAMES[resolution] : !urgent && priority !== 'medium' && PRIORITY_NAMES[priority],
    type !== 'feature' && TYPE_NAMES[type],
    ...labels,
    attachmentCount && attachmentCount + ' attached',
    dependencies.length > 0 && 'Depends on ' + dependencies.map((n) => '#' + n).join(', '),
  ].filter(Boolean);
  return (
    <FadeLabel className="flex-1">
      {urgent && (
        <span className="text-foreground">
          <span aria-hidden className="mr-1 inline-block size-1.5 rounded-full bg-warning-dot align-middle" />
          {PRIORITY_NAMES[priority]}
        </span>
      )}
      {urgent && facts.length > 0 && ' · '}
      {facts.join(' · ')}
    </FadeLabel>
  );
}

function dragCard(todo: Todo, e: React.DragEvent<HTMLDivElement>) {
  e.dataTransfer.setData('todo-id', todo.id);

  if (typeof e.dataTransfer.setDragImage === 'function') {
    const rect = e.currentTarget.getBoundingClientRect();
    const inner = e.currentTarget.cloneNode(true) as HTMLElement;
    inner.style.boxSizing = 'border-box';
    inner.style.width = `${rect.width}px`;
    inner.style.height = `${rect.height}px`;
    inner.style.margin = '0';
    inner.style.transform = 'rotate(-2deg)';

    const PAD = 16;
    const wrapper = document.createElement('div');
    wrapper.style.position = 'fixed';
    wrapper.style.top = '-9999px';
    wrapper.style.left = '-9999px';
    wrapper.style.width = `${rect.width + PAD * 2}px`;
    wrapper.style.height = `${rect.height + PAD * 2}px`;
    wrapper.style.padding = `${PAD}px`;
    wrapper.style.boxSizing = 'border-box';
    wrapper.style.opacity = '0.85';
    wrapper.style.pointerEvents = 'none';
    wrapper.appendChild(inner);
    document.body.appendChild(wrapper);
    void wrapper.offsetWidth;
    e.dataTransfer.setDragImage(wrapper, PAD + 16, PAD + 16);
    setTimeout(() => wrapper.remove(), 0);
  }
}
