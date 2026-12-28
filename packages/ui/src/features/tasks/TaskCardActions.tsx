import { useStartingTask } from './use-task-start';
import { Ellipsis, GitPullRequestArrow, Play, Trash2, Unlink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { Todo, TodoStatus } from '@/lib/api/todos';
import { useGitHubSyncStore } from './github/use-github-sync-store';
import { runOrToast } from './github/run-or-toast';
import { MoveItems } from './MoveItems';
import { useTaskSessions } from './task-sessions';
import { SessionLink } from './SessionLink';
import { relativeTime } from './relative-time';

interface Props {
  todo: Todo;
  menu: boolean;
  onMenu: (open: boolean) => void;
  onMove?: (id: string, status: TodoStatus) => void;
  onDelete: (id: string) => void;
  onStartSession: (todo: Todo) => void;
}

export function TaskCardActions({ todo, menu, onMenu, onMove, onDelete, onStartSession }: Props) {
  const busy = useStartingTask(`todo:${todo.id}`);
  const session = useTaskSessions(todo.id)?.[0];
  const prefix = 'tasks-card-';
  return (
    <div className="relative ml-auto flex shrink-0 items-center h-6" onClick={(e) => e.stopPropagation()}>
      {session ? (
        <SessionLink id={session} timed />
      ) : (
        <span className={cn('group-hover:hidden group-focus-within:hidden', menu && 'hidden')}>
          {relativeTime(todo.updated_at)}
        </span>
      )}
      <div
        className={cn(
          'flex max-w-0 items-center overflow-hidden group-focus-within:max-w-none group-hover:max-w-none',
          menu && 'max-w-none',
        )}
      >
        {!session && todo.status !== 'done' && (
          <Button
            size="xs"
            variant="ghost"
            className="focus-visible:focus-line-inset"
            busy={busy}
            aria-label="Start session"
            data-testid={prefix + 'start-' + todo.number}
            onClick={() => onStartSession(todo)}
          >
            <Play />
            Start
          </Button>
        )}
        <DropdownMenu open={menu} onOpenChange={onMenu}>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost"
              className="focus-visible:focus-line-inset"
              aria-label="Task actions"
              data-testid={prefix + 'menu-' + todo.number}
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <TaskCommands {...{ todo, onMove, onDelete }} />
        </DropdownMenu>
      </div>
    </div>
  );
}

function TaskCommands({ todo, onMove, onDelete }: Pick<Props, 'todo' | 'onMove' | 'onDelete'>) {
  const linked = useGitHubSyncStore((s) => s.link?.projectId === todo.project_id);
  const paired = useGitHubSyncStore((s) => !!s.pairs[todo.id]);
  const prefix = 'tasks-card-';
  return (
    <DropdownMenuContent align="end" className="w-auto min-w-48">
      {onMove && (
        <MoveItems
          from={todo.status}
          testIdOf={(status) => prefix + status + '-' + todo.number}
          onMove={(status) => onMove(todo.id, status)}
        />
      )}
      {linked && !paired && (
        <DropdownMenuItem
          data-testid={prefix + 'publish-' + todo.number}
          onSelect={() => useGitHubSyncStore.getState().openDialog({ kind: 'publish', todo })}
        >
          <GitPullRequestArrow />
          Publish to GitHub
        </DropdownMenuItem>
      )}
      {paired && (
        <DropdownMenuItem
          data-testid={prefix + 'unlink-' + todo.number}
          onSelect={() => void runOrToast('Unlink failed', () => useGitHubSyncStore.getState().unlinkPair(todo.id))}
        >
          <Unlink />
          Unlink from GitHub
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        data-testid={prefix + 'delete-' + todo.number}
        onSelect={() => onDelete(todo.id)}
      >
        <Trash2 />
        Delete task
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}
