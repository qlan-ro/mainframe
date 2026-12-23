import { Pencil, Play, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import type { Todo } from '@/lib/api/todos';
import { UnlinkPairButton } from './github/UnlinkPairButton';

interface Props {
  todo: Todo;
  onEdit: (todo: Todo) => void;
  onDelete: (id: string) => void;
  onStartSession: (todo: Todo) => void;
}

/** A card's actions, shown while the pointer or the keyboard is on the card. */
export function TaskCardActions({ todo, onEdit, onDelete, onStartSession }: Props) {
  const actions = [
    ...(todo.status === 'done'
      ? []
      : [{ id: 'start', label: 'Start session', Icon: Play, ink: 'text-accent-ink', run: () => onStartSession(todo) }]),
    { id: 'edit', label: 'Edit task', Icon: Pencil, ink: 'text-muted-foreground', run: () => onEdit(todo) },
    {
      id: 'delete',
      label: 'Delete task',
      Icon: Trash2,
      ink: 'text-muted-foreground hover:text-destructive',
      run: () => onDelete(todo.id),
    },
  ];
  return (
    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 group-has-focus-visible:opacity-100">
      <UnlinkPairButton todo={todo} />
      {actions.map(({ id, label, Icon, ink, run }) => (
        <Hint key={id} label={label}>
          <Button
            variant="ghost"
            size="icon-xs"
            data-testid={`tasks-card-${id}-${todo.number}`}
            aria-label={label}
            className={ink}
            onClick={(event) => {
              event.stopPropagation();
              run();
            }}
          >
            <Icon />
          </Button>
        </Hint>
      ))}
    </div>
  );
}
