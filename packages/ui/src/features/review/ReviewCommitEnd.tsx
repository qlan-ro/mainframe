/** What takes the place of the commit form after "Commit and push". */
import { Check, CircleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useHost } from '@/lib/host';
import { cn } from '@/lib/utils';
import type { CommitEnd } from './review-push';

interface ReviewCommitEndProps {
  end: CommitEnd;
  busy: boolean;
  onDone: () => void;
  onPush: () => void;
}

export function ReviewCommitEnd({ end, busy, onDone, onPush }: ReviewCommitEndProps) {
  const host = useHost();
  const pushed = end.place !== undefined;
  const { pullRequestUrl } = end;
  const where = pushed ? `now on ${end.place}` : 'only on this computer';
  const Icon = pushed ? Check : CircleAlert;
  return (
    <div
      role="status"
      data-testid="review-commit-end"
      className="flex flex-1 flex-col items-center justify-center text-center"
    >
      <span
        className={cn(
          'mb-3 flex size-11 items-center justify-center rounded-full',
          pushed ? 'bg-success/10 text-success' : 'bg-fail/10 text-fail',
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <p className="text-sm font-semibold text-foreground">
        {pushed ? 'Committed and pushed' : 'Committed, but not pushed'}
      </p>
      <p className="mt-1.5 text-xs text-muted-foreground wrap-anywhere">
        {end.files ? `${end.files}, ${where}` : `The merge is ${where}`}
      </p>
      {end.reason && (
        <p className="mt-2 max-h-40 overflow-y-auto text-xs text-fail whitespace-pre-line wrap-anywhere">
          {end.reason}
        </p>
      )}
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" data-testid="review-commit-done" onClick={onDone}>
          Done
        </Button>
        {!pushed && (
          <Button size="sm" data-testid="review-commit-push-again" busy={busy} onClick={onPush}>
            Push again
          </Button>
        )}
        {pullRequestUrl && (
          <Button
            size="sm"
            data-testid="review-create-pr"
            onClick={() => {
              void host.shell.openExternal(pullRequestUrl);
              onDone();
            }}
          >
            Create pull request
          </Button>
        )}
      </div>
    </div>
  );
}
