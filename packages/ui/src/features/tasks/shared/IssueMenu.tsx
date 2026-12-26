import { Ellipsis } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent } from '@/components/ui/dropdown-menu';
import type { TodoStatus } from '@/lib/api/todos';
import { MoveItems } from '../MoveItems';
import type { SharedTask } from './use-shared-tasks';

export function IssueMenu({
  task,
  onMove,
  menu,
  onMenu,
}: {
  menu: boolean;
  onMenu: (open: boolean) => void;
  task: SharedTask;
  onMove: (id: string, status: TodoStatus) => void;
}) {
  const { id, status } = task.issue;
  return (
    <span
      onClick={(event) => event.stopPropagation()}
      className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 has-data-[state=open]:opacity-100"
    >
      <DropdownMenu open={menu} onOpenChange={onMenu}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" data-testid={'tasks-shared-menu-' + id} aria-label="Task actions">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-48">
          <MoveItems
            from={status}
            testIdOf={(next) => 'tasks-shared-' + next + '-' + id}
            onMove={(next) => onMove(id, next)}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}
