import { useEffect, useState } from 'react';
import { CircleX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';

type Retry = { onRetry: () => void | Promise<unknown>; testId: string; retrying?: boolean };
type StateRowProps = { message: string } & (
  | { state: 'empty' }
  | ({ state: 'loading' } & (Retry | { onRetry?: never }))
  | ({ state: 'failed'; reason: string } & Retry)
);

function useWaitSeconds(loading: boolean) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!loading) {
      setSeconds(0);
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      if (elapsed >= 10) setSeconds(elapsed);
    }, 1000);
    return () => clearInterval(timer);
  }, [loading]);
  return seconds;
}

function RetryButton({ onRetry, testId, retrying }: Retry) {
  const [pending, setPending] = useState(false);
  const busy = pending || retrying;
  async function retry() {
    if (busy) return;
    setPending(true);
    try {
      await onRetry();
    } catch {
      // The caller supplies the public reason, never the rejected payload.
    } finally {
      setPending(false);
    }
  }
  return (
    <Button
      className="ml-auto shrink-0"
      variant="outline"
      size="xs"
      data-testid={testId}
      disabled={busy}
      onClick={retry}
    >
      {busy ? 'Retrying…' : 'Retry'}
    </Button>
  );
}

export function StateRow(props: StateRowProps) {
  const seconds = useWaitSeconds(props.state === 'loading');
  const failed = props.state === 'failed';
  return (
    <div
      role={failed ? 'alert' : 'status'}
      className="flex min-h-7 min-w-0 items-center gap-1.5 text-meta text-muted-foreground"
    >
      {failed && <CircleX aria-hidden className="size-3.5 shrink-0 text-fail" />}
      {props.state === 'loading' && <Spinner aria-hidden className="size-3.5 shrink-0" />}
      <FadeLabel tooltipDelay={500}>
        <span className={failed ? 'text-fail' : undefined}>{props.message}</span>
        {failed && <> · {props.reason}</>}
      </FadeLabel>
      {seconds > 0 && props.state === 'loading' && <span>{seconds}s</span>}
      {props.state !== 'empty' && props.onRetry && (failed || seconds > 0) && <RetryButton {...props} />}
    </div>
  );
}
