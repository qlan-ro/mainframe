import { useEffect, useState } from 'react';
import { CircleX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';

type Retry = { onRetry: () => void | Promise<unknown>; testId: string };
type StateRowProps = { message: string } & (
  | { state: 'empty' }
  | ({ state: 'loading' } & (Retry | { onRetry?: never }))
  | ({ state: 'failed'; reason: string } & Retry)
);

/** Seconds spent loading, once that is long enough to say. */
function useLongWait(loading: boolean) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!loading) return;
    const start = Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      if (elapsed >= 10) setSeconds(elapsed);
    }, 1000);
    return () => {
      clearInterval(timer);
      setSeconds(0);
    };
  }, [loading]);
  return seconds;
}

function RetryButton({ onRetry, testId }: Retry) {
  const [busy, setBusy] = useState(false);
  async function retry() {
    if (busy) return;
    setBusy(true);
    try {
      await onRetry();
    } catch {
      // The caller supplies the public reason, never the rejected payload.
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button className="ml-auto shrink-0" variant="outline" size="xs" data-testid={testId} busy={busy} onClick={retry}>
      {busy ? 'Retrying…' : 'Retry'}
    </Button>
  );
}

export function StateRow(props: StateRowProps) {
  const failed = props.state === 'failed';
  const seconds = useLongWait(props.state === 'loading');
  const message = seconds ? props.message.replace(/^Loading/, 'Still loading') : props.message;
  return (
    <div
      role={failed ? 'alert' : 'status'}
      className="flex min-h-7 min-w-0 items-center gap-1.5 text-meta text-muted-foreground"
    >
      {failed && <CircleX aria-hidden className="size-3.5 shrink-0 text-fail" />}
      {props.state === 'loading' && <Spinner aria-hidden className="size-3.5 shrink-0" />}
      <FadeLabel>
        <span className={failed ? 'text-fail' : undefined}>{message}</span>
        {failed && <> · {props.reason}</>}
      </FadeLabel>
      {seconds > 0 && (
        <span aria-hidden className="shrink-0 tabular-nums">
          {seconds} s
        </span>
      )}
      {props.state === 'loading' && seconds > 0 && props.onRetry && <RetryButton {...props} />}
      {failed && <RetryButton {...props} />}
    </div>
  );
}
