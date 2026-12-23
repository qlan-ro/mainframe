/** The "N agent notes / Submit review" bar of the code editor, the diff editor and Review. */
import { MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface SubmitReviewBarProps {
  count: number;
  filledCount: number;
  onSubmit: () => void;
  /** How many files the notes are in, where they can be in several. */
  fileCount?: number;
  placement?: 'top' | 'bottom';
  sending?: boolean;
}

export function SubmitReviewBar({
  count,
  filledCount,
  onSubmit,
  fileCount = 1,
  placement = 'top',
  sending = false,
}: SubmitReviewBarProps) {
  return (
    <div
      data-testid="editor-submit-review"
      className={cn(
        'flex shrink-0 items-center gap-2 border-border bg-card px-3',
        placement === 'top' ? 'h-7.5 border-b' : 'h-10 border-t pr-7',
      )}
    >
      <MessageSquare className="size-3 shrink-0 text-accent-ink" aria-hidden />
      <span className="text-xs text-muted-foreground">
        {count} agent {count === 1 ? 'note' : 'notes'}
        {fileCount > 1 && ` in ${fileCount} files`}
      </span>
      <div className="flex-1" />
      <Button
        data-testid="editor-submit-review-btn"
        variant="secondary"
        size="xs"
        onClick={onSubmit}
        disabled={filledCount === 0 || sending}
      >
        {sending ? 'Sending…' : `Submit review (${count})`}
      </Button>
    </div>
  );
}
