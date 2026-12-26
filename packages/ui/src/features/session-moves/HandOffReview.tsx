import type { PrivateForkRow } from '@qlan-ro/mainframe-types';
import type { UnseenContent } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { TriangleAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { ProblemAlert } from './ProblemAlert';
import { sizeProblem } from './review-rules';
import type { Keeping } from './SecretFiles';
import { TravelReview } from './TravelReview';
import { Unseen } from './Unseen';

interface ReviewContentsProps {
  review: Pick<MoveReview, 'git' | 'scheduled' | 'losses'>;
  rows: PrivateForkRow[];
  /** What came up since the sender offered the chat. */
  unseen?: UnseenContent;
  /** Who has an open offer of the chat, which this ends. */
  withdraws?: string;
  /** The composer holds a message that won't go along. */
  unsent?: boolean;
  /** That message has files, which only wait in memory for the chat to arrive. */
  unsentFiles?: boolean;
  nextStep?: string;
  /** Something was changed, and the answer for that is on its way. */
  checking?: boolean;
  keeping?: Keeping;
}

function UnsentMessage() {
  return (
    <Alert className="border-warning-border bg-warning-surface" data-testid="hand-off-unsent">
      <TriangleAlert className="text-warning" />
      <AlertTitle className="line-clamp-none">Your unsent message doesn’t go along</AlertTitle>
      <AlertDescription className="text-foreground">Send or copy it first if you still need it.</AlertDescription>
    </Alert>
  );
}

export function ReviewContents(props: ReviewContentsProps) {
  const { review, rows, unseen, withdraws, unsent, unsentFiles, nextStep, checking = false, keeping } = props;
  return (
    <div className="flex min-w-0 flex-col gap-5" aria-busy={checking} data-testid="hand-off-contents">
      <ProblemAlert problem={sizeProblem(review.git)} />
      {unseen && <Unseen unseen={unseen} />}
      {withdraws && (
        <p className="text-sm" data-testid="hand-off-withdraws">
          This withdraws your offer to {withdraws}.
        </p>
      )}
      {unsent && <UnsentMessage />}
      {unsentFiles && (
        <p className="text-sm" data-testid="hand-off-unsent-files">
          If you quit Mainframe before the chat arrives, your unsent message loses its attachments.
        </p>
      )}
      <TravelReview {...review} rows={rows} nextStep={nextStep} keeping={keeping} checking={checking} />
    </div>
  );
}

interface HandOffReviewProps extends ReviewContentsProps {
  to: string;
  busy: boolean;
  confirm: () => void;
  cancel: () => void;
}

/** The accepted chat once more, before it goes to the person who has it coming. */
export function HandOffReview({ to, busy, confirm, cancel, ...contents }: HandOffReviewProps) {
  return (
    <>
      <div className="min-h-0 min-w-0 overflow-auto scroll-fade-y" data-testid="hand-off-review-body">
        <ReviewContents {...contents} />
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={cancel} data-testid="hand-off-cancel">
          Cancel
        </Button>
        <Button disabled={busy || !!sizeProblem(contents.review.git)} onClick={confirm} data-testid="hand-off-confirm">
          Hand off to {to}
        </Button>
      </DialogFooter>
    </>
  );
}
