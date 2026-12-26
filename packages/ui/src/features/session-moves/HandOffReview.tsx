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
  /** Of the message that goes along, what points into the files here and stays: “2 captures and 1 code note”. */
  stays?: string;
  nextStep?: string;
  /** Something was changed, and the answer for that is on its way. */
  checking?: boolean;
  keeping?: Keeping;
}

function StaysHere({ title, advice, testId }: { title: string; advice: string; testId: string }) {
  return (
    <Alert className="border-warning-border bg-warning-surface" data-testid={testId}>
      <TriangleAlert className="text-warning" />
      <AlertTitle className="line-clamp-none">{title}</AlertTitle>
      <AlertDescription className="text-foreground">{advice}</AlertDescription>
    </Alert>
  );
}

export function ReviewContents(props: ReviewContentsProps) {
  const { review, rows, unseen, withdraws, unsent, stays, nextStep, checking = false, keeping } = props;
  return (
    <div className="flex min-w-0 flex-col gap-5" aria-busy={checking} data-testid="hand-off-contents">
      <ProblemAlert problem={sizeProblem(review.git)} />
      {unseen && <Unseen unseen={unseen} />}
      {withdraws && (
        <p className="text-sm" data-testid="hand-off-withdraws">
          This withdraws your offer to {withdraws}.
        </p>
      )}
      {unsent && (
        <StaysHere
          title="Your unsent message doesn’t go along"
          advice="Send or copy it first if you still need it."
          testId="hand-off-unsent"
        />
      )}
      {stays && (
        <StaysHere
          title={`Not going along with your message: ${stays}`}
          advice="They belong to the files here. Send the message first if the agent needs them."
          testId="hand-off-stays"
        />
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
