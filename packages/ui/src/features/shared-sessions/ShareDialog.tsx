import { RefreshCwIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { PlainTranscript } from './PlainTranscript';
import { AudienceSection, VisibilityNotice } from './ShareAudience';
import { useShareReview, type ShareReviewInput } from './use-share-review';

export type ShareDialogProps = ShareReviewInput;

type ReviewState = ReturnType<typeof useShareReview>;

function ReviewBody({ review }: { review: ReviewState }) {
  const { frame } = review;
  if (!frame) return null;
  return (
    <div className="min-h-0 space-y-4 overflow-auto pr-1 text-sm">
      <VisibilityNotice count={frame.rows.length} />

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="min-w-0 truncate text-title font-medium text-foreground" data-testid="share-preview-title">
            {frame.title || 'Untitled session'}
          </h3>
          <Button
            size="xs"
            variant="ghost"
            disabled={review.busy}
            data-testid="share-reload-preview"
            onClick={review.reload}
          >
            <RefreshCwIcon />
            Reload preview
          </Button>
        </div>
        <div className="max-h-56 overflow-auto rounded-md border border-border bg-background p-2">
          <PlainTranscript rows={frame.rows} testIdPrefix="share-preview" />
        </div>
      </section>

      <AudienceSection
        mode={review.mode}
        members={review.otherMembers}
        selectedIds={review.selectedIds}
        disabled={review.busy}
        onModeChange={review.changeMode}
        onToggleMember={review.toggleMember}
      />

      <Label className="flex cursor-pointer items-start gap-2.5 font-normal">
        <Checkbox
          checked={review.acknowledged}
          disabled={review.busy}
          data-testid="share-review-ack"
          onCheckedChange={(checked) => review.setAcknowledged(checked === true)}
        />
        <span className="leading-snug text-foreground">
          I reviewed the exact messages, tool output, and future visibility, and it’s fine to share.
        </span>
      </Label>

      {review.submitError && (
        <Alert variant="fail" data-testid="share-submit-error">
          <AlertTitle>Couldn’t share session</AlertTitle>
          <AlertDescription>{review.submitError}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

export function ShareDialog(props: ShareDialogProps) {
  const review = useShareReview(props);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !review.busy) props.onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[90vh] grid-rows-[auto_minmax(0,1fr)_auto] gap-4 sm:max-w-xl"
        data-testid="share-dialog"
      >
        <DialogHeader>
          <DialogTitle>Review and share branch</DialogTitle>
          <DialogDescription>
            Check the exact transcript and choose who can follow this session read-only.
          </DialogDescription>
        </DialogHeader>

        {review.loading && (
          <p role="status" className="py-4 text-sm text-muted-foreground" data-testid="share-loading">
            Loading branch preview…
          </p>
        )}

        {!review.loading && review.loadError && (
          <Alert variant="fail" data-testid="share-load-error">
            <AlertTitle>Preview unavailable</AlertTitle>
            <AlertDescription className="gap-2">
              <span>{review.loadError}</span>
              <Button size="xs" variant="outline" data-testid="share-load-retry" onClick={review.reload}>
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {!review.loading && !review.loadError && <ReviewBody review={review} />}

        <DialogFooter>
          <Button size="sm" variant="outline" data-testid="share-cancel" disabled={review.busy} onClick={props.onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            data-testid="share-submit"
            disabled={!review.canSubmit}
            onClick={() => void review.submit()}
          >
            {review.busy ? 'Sharing…' : 'Share read-only'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
