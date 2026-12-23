import type { PrivateForkRow } from '@qlan-ro/mainframe-types';
import type { UnseenContent } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { TriangleAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import type { MovePhase } from './move-flow';
import { ProblemAlert } from './ProblemAlert';
import { sizeProblem } from './review-rules';
import { TravelReview } from './TravelReview';
import { Unseen } from './Unseen';

const PHASE: Record<MovePhase | 'check', string> = {
  check: 'Checking the chat…',
  export: 'Reading the changes…',
  stage: 'Copying to a fresh worktree…',
  commit: 'Moving the chat over…',
  activate: 'Opening the chat…',
};

export interface HandOffReviewProps {
  to: { kind: 'worker' | 'member'; name: string };
  review: Pick<MoveReview, 'git' | 'scheduled' | 'losses'>;
  rows: PrivateForkRow[];
  /** What came up since the sender offered the chat. */
  unseen?: UnseenContent;
  /** Who has an open offer of the chat, which this ends. */
  withdraws?: string;
  /** The composer holds a message that won't go along. */
  unsent?: boolean;
  nextStep?: string;
  phase?: MovePhase | 'check';
  busy?: boolean;
  /** Something else keeps the chat here, which the dialog says above. */
  refused?: boolean;
  confirm: () => void;
  back?: () => void;
  cancel: () => void;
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

function ReviewFooter(props: HandOffReviewProps) {
  const { phase, busy = false } = props;
  const locked = phase === 'commit' || phase === 'activate';
  const tooLarge = !!sizeProblem(props.review.git);
  return (
    <DialogFooter>
      {phase || !props.back ? (
        <Button variant="outline" onClick={props.cancel} disabled={locked} data-testid="hand-off-cancel">
          Cancel
        </Button>
      ) : (
        <Button variant="outline" onClick={props.back} disabled={busy} data-testid="hand-off-back">
          Back
        </Button>
      )}
      <Button
        disabled={!!phase || busy || props.refused || tooLarge}
        onClick={props.confirm}
        data-testid="hand-off-confirm"
      >
        Hand off to {props.to.name}
      </Button>
    </DialogFooter>
  );
}

export function HandOffReview(props: HandOffReviewProps) {
  const { to, review, phase } = props;
  const tooLarge = sizeProblem(review.git);
  return (
    <>
      <div
        className="flex min-h-0 min-w-0 flex-col gap-5 overflow-auto scroll-fade-y"
        data-testid="hand-off-review-body"
      >
        <ProblemAlert problem={tooLarge} />
        {props.unseen && <Unseen unseen={props.unseen} />}
        {props.withdraws && (
          <p className="text-sm" data-testid="hand-off-withdraws">
            This withdraws your offer to {props.withdraws}.
          </p>
        )}
        {props.unsent && <UnsentMessage />}
        <TravelReview {...review} rows={props.rows} nextStep={to.kind === 'worker' ? props.nextStep : undefined} />
      </div>
      {phase && (
        <p role="status" className="text-sm text-muted-foreground">
          {PHASE[phase]}
        </p>
      )}
      <ReviewFooter {...props} />
    </>
  );
}
