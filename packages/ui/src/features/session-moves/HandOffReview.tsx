import type { PrivateForkRow } from '@qlan-ro/mainframe-types';
import type { UnseenContent } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import type { MovePhase } from './move-flow';
import { ProblemAlert } from './ProblemAlert';
import { sizeProblem, sizeText } from './review-rules';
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

function branchLine(git: MoveReview['git']) {
  const branch = git.branch ? `Branch ${git.branch}` : 'No branch checked out';
  const changed = git.commits.total + git.staged.total + git.unstaged.total > 0;
  return changed ? `${branch}, ${sizeText(git.payloadBytes)} of changes` : `${branch}, no Git changes to copy`;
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
  const { git } = review;
  const tooLarge = sizeProblem(git);
  return (
    <>
      <div
        className="flex min-h-0 min-w-0 flex-col gap-3 overflow-auto scroll-fade-y"
        data-testid="hand-off-review-body"
      >
        <ProblemAlert problem={tooLarge} />
        {props.unseen && <Unseen unseen={props.unseen} />}
        {props.withdraws && (
          <p className="text-sm font-medium" data-testid="hand-off-withdraws">
            This withdraws your offer to {props.withdraws}.
          </p>
        )}
        <p className="text-sm">{branchLine(git)}</p>
        {props.unsent && (
          <p className="text-sm font-medium" data-testid="hand-off-unsent">
            Your unsent message doesn’t go along. Send or copy it first if you still need it.
          </p>
        )}
        {props.nextStep && to.kind === 'worker' && (
          <p className="text-sm" data-testid="hand-off-next-step">
            The agent carries on there with: {props.nextStep}
          </p>
        )}
        <TravelReview {...review} rows={props.rows} />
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
