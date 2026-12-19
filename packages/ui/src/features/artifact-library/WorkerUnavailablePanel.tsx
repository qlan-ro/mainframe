import { RefreshCwIcon, ServerOffIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { PendingEdits } from './DraftDetailPane';

/** Unsaved edits to one draft on one worker, held in memory only. */
export interface KeptEdits {
  draftId: string;
  title: string;
  edits: PendingEdits;
}

interface Props {
  label: string;
  message: string;
  kept: KeptEdits | null;
  onRetry: () => void;
  onDiscard: () => void;
}

export function WorkerUnavailablePanel({ label, message, kept, onRetry, onDiscard }: Props) {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <Alert data-testid="worker-library-unavailable" className="max-w-md">
        <ServerOffIcon className="size-4" />
        <AlertTitle>Can’t reach drafts on {label}</AlertTitle>
        <AlertDescription>
          <p>{message} Its drafts stay there and open again when it reconnects.</p>
          {kept && (
            <p data-testid="worker-library-kept">
              Your unsaved edits to {kept.title} stay in this window until you save them on {label} or discard them.
            </p>
          )}
          <div className="flex gap-2">
            <Button size="xs" variant="outline" data-testid="worker-library-retry" onClick={onRetry}>
              <RefreshCwIcon className="size-3" />
              Retry
            </Button>
            {kept && (
              <Button size="xs" variant="destructive" data-testid="worker-library-discard" onClick={onDiscard}>
                Discard edits
              </Button>
            )}
          </div>
        </AlertDescription>
      </Alert>
    </div>
  );
}
