import { useNow } from '@/lib/use-now';
import { formatPastMoment } from '../domain/moments';
import type { StepFailure } from './issue-focus';

/** How the step went wrong in the run the person came from. */
export function FailureNote({ failure: { reason, at } }: { failure: StepFailure }) {
  const now = useNow();
  return (
    <p role="alert" className="rounded-md border border-fail/40 bg-fail/5 px-3 py-2 text-meta wrap-anywhere text-fail">
      <strong className="font-semibold">Failed {formatPastMoment(at, now)}.</strong> {reason}
    </p>
  );
}
