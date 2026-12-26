import { useState, type ReactNode } from 'react';
import { Ellipsis } from 'lucide-react';
import { Button, RowActions } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { AddStepMenu, type AddStepMenuProps } from './AddStepMenu';

export interface Controls {
  index: number;
  count: number;
  move: (index: number) => void;
  insert: AddStepMenuProps;
  initialOpen: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
}

interface Props extends Controls {
  id: string;
  label: string;
  open: boolean;
  toggle: () => void;
  remove: () => void;
  children?: ReactNode;
}

function Actions({ id, index, count, move, insert, remove }: Props) {
  const [adding, setAdding] = useState(false);
  if (adding) return <AddStepMenu {...insert} above onClose={() => setAdding(false)} />;
  return (
    <RowActions>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" data-testid={'automations-step-menu-' + id} aria-label="Step actions">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            data-testid={'automations-step-up-' + id}
            disabled={index === 0}
            onSelect={() => move(index - 1)}
          >
            Move up
          </DropdownMenuItem>
          <DropdownMenuItem
            data-testid={'automations-step-down-' + id}
            disabled={index === count - 1}
            onSelect={() => move(index + 1)}
          >
            Move down
          </DropdownMenuItem>
          <DropdownMenuItem data-testid={'automations-step-above-' + id} onSelect={() => setAdding(true)}>
            Add step above…
          </DropdownMenuItem>
          <DropdownMenuItem data-testid={'automations-step-delete-' + id} variant="destructive" onSelect={remove}>
            Remove step
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </RowActions>
  );
}

export function StepHeading(props: Props) {
  const { id, label, open, toggle, onDragStart, onDragEnd, children } = props;
  return (
    <div className="group flex items-center gap-1 px-2">
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-grab items-center gap-2 py-2 text-left text-body focus-visible:focus-line-inset"
        draggable
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        aria-expanded={open}
        data-testid={'automations-step-setup-' + id}
        onClick={toggle}
      >
        <FadeLabel className="max-w-[65%] shrink-0 font-medium">{label}</FadeLabel>
        {!open && <span className="min-w-0 truncate text-meta text-muted-foreground">{children}</span>}
      </button>
      <Actions {...props} />
    </div>
  );
}
