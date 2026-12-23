/** LoadState — what stands in for a list that is not known yet: a loading line, or a short error with Retry. */
import { Button } from '@/components/ui/button';

export interface LoadStateProps {
  /** What is being loaded, as it reads after "Loading" and "Could not load". */
  what: string;
  error: string | null;
  onRetry: () => void;
  testId: string;
}

export function LoadState({ what, error, onRetry, testId }: LoadStateProps) {
  if (error == null) {
    return (
      <p role="status" data-testid={`${testId}-loading`} className="text-sm text-muted-foreground">
        Loading {what}…
      </p>
    );
  }
  return (
    <div role="alert" data-testid={`${testId}-error`} className="grid justify-items-start gap-2 text-sm">
      <div>
        <p className="text-fail">Could not load {what}.</p>
        {error && <p className="text-xs wrap-anywhere text-muted-foreground">{error}</p>}
      </div>
      <Button size="sm" variant="outline" data-testid={`${testId}-retry`} onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}
