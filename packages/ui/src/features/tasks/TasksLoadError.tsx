import { Button } from '@/components/ui/button';
import { refreshCloud } from '../cloud/workspace';

/** Says which tasks are missing from the board. The ones that did load stay on it. */
export function TasksLoadError({ own, shared, retry }: { own: boolean; shared: boolean; retry: () => void }) {
  if (!own && !shared) return null;
  function again() {
    if (own) retry();
    if (shared) void refreshCloud();
  }
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-1.5">
      <p role="alert" className="text-body text-fail">
        {own ? 'Couldn’t load every task.' : 'Couldn’t load tasks of shared projects.'}
      </p>
      <Button variant="link" size="xs" className="px-0" data-testid="tasks-board-retry" onClick={again}>
        Retry
      </Button>
    </div>
  );
}
