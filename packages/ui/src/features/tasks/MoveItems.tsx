import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import type { TodoStatus } from '@/lib/api/todos';
import { STATUS_NAMES, STATUSES } from './task-names';

interface Props {
  from: TodoStatus;
  testIdOf: (status: TodoStatus) => string;
  onMove: (status: TodoStatus) => void;
}

/** The rows of a card's menu that move it to another column. */
export function MoveItems({ from, testIdOf, onMove }: Props) {
  return STATUSES.filter((status) => status !== from).map((status) => {
    const back = STATUSES.indexOf(status) < STATUSES.indexOf(from);
    const Icon = status === 'done' ? Check : back ? ArrowLeft : ArrowRight;
    return (
      <DropdownMenuItem key={status} data-testid={testIdOf(status)} onSelect={() => onMove(status)}>
        <Icon />
        Move to {STATUS_NAMES[status]}
      </DropdownMenuItem>
    );
  });
}
