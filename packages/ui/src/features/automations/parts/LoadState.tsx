/** LoadState — what stands in for a list that is not known yet: a loading line, or a short error with Retry. */
import { LoadError, LoadingLine } from '@/features/settings/panes/shared/LoadState';

export interface LoadStateProps {
  /** What is being loaded, as it reads after "Loading" and "Couldn’t load". */
  what: string;
  error: string | null;
  onRetry: () => void;
  testId: string;
}

export function LoadState({ what, error, onRetry, testId }: LoadStateProps) {
  if (error == null) {
    return (
      <div data-testid={`${testId}-loading`}>
        <LoadingLine label={`Loading ${what}…`} />
      </div>
    );
  }
  return (
    <div data-testid={`${testId}-error`}>
      <LoadError message={`Couldn’t load ${what}.`} detail={error} onRetry={onRetry} testId={`${testId}-retry`} />
    </div>
  );
}
