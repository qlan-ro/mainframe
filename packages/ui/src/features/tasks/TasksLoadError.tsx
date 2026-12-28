import { StateRow } from '@/features/shared/StateRow';
import { refreshCloud } from '../cloud/workspace';

/** Says which tasks are missing from the board. The ones that did load stay on it. */
export function TasksLoadError({ own, shared, retry }: { own: boolean; shared: boolean; retry: () => unknown }) {
  if (!own && !shared) return null;
  const again = () => Promise.all([own && retry(), shared && refreshCloud()]);
  return (
    <div className="shrink-0 border-b border-border px-4 py-1">
      <StateRow
        state="failed"
        message={own ? 'Couldn’t load every task' : 'Couldn’t load tasks of shared projects'}
        reason={own ? 'a worker didn’t answer' : 'Mainframe Cloud didn’t answer'}
        onRetry={again}
        testId="tasks-board-retry"
      />
    </div>
  );
}
