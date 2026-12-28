import { CircleX } from 'lucide-react';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';
import { StateRow, stillLoading, useLongWait } from './StateRow';

type MenuStateRowProps = { message: string; onRetry: () => void; testId: string } & (
  { state: 'loading' } | { state: 'failed'; reason: string }
);

/** `StateRow` inside a menu. The arrow keys reach only menu rows, so the row itself retries. */
export function MenuStateRow(props: MenuStateRowProps) {
  const failed = props.state === 'failed';
  const seconds = useLongWait(!failed);
  if (!failed && !seconds)
    return (
      <div className="px-2.5 py-1">
        <StateRow state="loading" message={props.message} onRetry={null} />
      </div>
    );
  return (
    <DropdownMenuItem
      data-testid={props.testId}
      onSelect={(event) => {
        event.preventDefault();
        props.onRetry();
      }}
    >
      {failed ? <CircleX className="text-fail!" /> : <Spinner aria-hidden />}
      <FadeLabel className="max-w-60 flex-1 text-meta text-muted-foreground">
        {failed ? (
          <>
            <span className="text-fail">{props.message}</span> · {props.reason}
          </>
        ) : (
          `${stillLoading(props.message)} ${seconds} s`
        )}
      </FadeLabel>
      Retry
    </DropdownMenuItem>
  );
}
