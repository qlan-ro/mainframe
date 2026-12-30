import { SelectItem } from '@/components/ui/select';
import { FadeLabel } from '@/components/ui/fade-label';
import { useWorkerOffline } from '../sessions/runtime/worker-sessions';
import type { MoveDestination } from './destinations';

/** A worker in a list. One that doesn't answer says so and can't be chosen. */
export function WorkerOption({ worker, value, testId }: { worker: MoveDestination; value: string; testId: string }) {
  const offline = useWorkerOffline(worker.id);
  return (
    <SelectItem value={value} disabled={offline} data-testid={testId}>
      <FadeLabel>{worker.label}</FadeLabel>
      {offline && <span className="shrink-0 text-xs text-muted-foreground">Offline</span>}
    </SelectItem>
  );
}
