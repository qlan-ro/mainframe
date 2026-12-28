import { useEffect, useState } from 'react';
import { CircleX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

type Retry = { onRetry: () => void | Promise<unknown>; testId: string };
/** For a wait on a person, a process or the app's own code: nothing can be fetched again. */
type NoRetry = { onRetry: null; testId?: never };
type StateRowProps = {
  message: string;
  /** Shows a long reason on several lines, for a panel too narrow to hold it. */
  wrap?: boolean;
} & ({ state: 'empty' } | ({ state: 'loading' } & (Retry | NoRetry)) | ({ state: 'failed'; reason: string } & Retry));

/** Seconds spent loading, once that is long enough to say. */
export function useLongWait(loading: boolean) {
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

export const stillLoading = (message: string) => message.replace(/^Loading/, 'Still loading');

function RetryButton({ onRetry, testId, seconds }: Retry & { seconds?: number }) {
  const [pending, setPending] = useState(false);
  const [restarted, setRestarted] = useState<number>();
  const busy = pending || (seconds !== undefined && restarted !== undefined && seconds - restarted < 10);
  async function retry() {
    if (busy) return;
    setPending(true);
    try {
      const work = onRetry();
      if (work) await work;
      else setRestarted(seconds);
    } catch {
      // The caller supplies the public reason, never the rejected payload.
    } finally {
      setPending(false);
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
  const message = seconds ? stillLoading(props.message) : props.message;
  const text = (
    <>
      <span className={failed ? 'text-fail' : undefined}>{message}</span>
      {failed && <> · {props.reason}</>}
    </>
  );
  return (
    <div
      role={failed ? 'alert' : 'status'}
      className={cn(
        'flex min-h-7 min-w-0 gap-1.5 text-meta text-muted-foreground',
        props.wrap ? 'items-start [&>svg]:mt-1.5' : 'items-center',
      )}
    >
      {failed && <CircleX aria-hidden className="size-3.5 shrink-0 text-fail" />}
      {props.state === 'loading' && <Spinner aria-hidden className="size-3.5 shrink-0" />}
      {props.wrap ? (
        <span className="min-w-0 py-1 [overflow-wrap:anywhere]">{text}</span>
      ) : (
        <FadeLabel>{text}</FadeLabel>
      )}
      {seconds > 0 && (
        <span aria-hidden className="shrink-0 tabular-nums">
          {seconds} s
        </span>
      )}
      {props.state === 'loading' && seconds > 0 && props.onRetry && (
        <RetryButton onRetry={props.onRetry} testId={props.testId} seconds={seconds} />
      )}
      {failed && <RetryButton {...props} />}
    </div>
  );
}
