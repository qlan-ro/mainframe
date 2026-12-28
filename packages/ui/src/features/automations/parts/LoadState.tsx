/** LoadState — what stands in for a list that is not known yet: a loading line, or what failed and why, with Retry. */
import { StateRow } from '@/features/shared/StateRow';

export interface LoadStateProps {
  /** What is being loaded, as it reads after "Loading" and "Couldn’t load". */
  what: string;
  error: string | null;
  /** Retry says "Retrying…" until the promise settles. */
  onRetry: () => void | Promise<void>;
  testId: string;
}

export function LoadState({ what, error, onRetry, testId }: LoadStateProps) {
  const retry = { onRetry, testId: `${testId}-retry` };
  return (
    <div data-testid={`${testId}-${error == null ? 'loading' : 'error'}`} className="max-w-full min-w-0">
      {error == null ? (
        <StateRow state="loading" message={`Loading ${what}…`} {...retry} />
      ) : (
        <StateRow state="failed" message={`Couldn’t load ${what}`} reason={error} {...retry} />
      )}
    </div>
  );
}
