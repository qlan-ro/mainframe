import { Button } from '@/components/ui/button';
import { useNewTask } from './use-new-task';

interface Props {
  projectIds: readonly string[];
  /** The filters hide every task there is. */
  filtered: boolean;
  onClearFilters: () => void;
}

/** The board without a card to show. */
export function TasksEmpty({ projectIds, filtered, onClearFilters }: Props) {
  const newTask = useNewTask(projectIds);
  return (
    <div
      data-testid="tasks-board-empty"
      className="flex flex-1 flex-col items-center justify-center gap-3 bg-background p-6 text-center"
    >
      <p className="text-sm font-medium">{filtered ? 'No tasks match' : 'No tasks yet'}</p>
      {filtered ? (
        <Button size="sm" variant="outline" data-testid="tasks-empty-clear" onClick={onClearFilters}>
          Clear filters
        </Button>
      ) : (
        newTask && (
          <Button size="sm" data-testid="tasks-empty-new" onClick={newTask}>
            New task
          </Button>
        )
      )}
    </div>
  );
}
