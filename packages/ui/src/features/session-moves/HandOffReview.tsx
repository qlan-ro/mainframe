import type { PrivateForkRow } from '@qlan-ro/mainframe-types';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import type { MovePhase } from './move-flow';
import { ProblemAlert } from './ProblemAlert';
import { sizeProblem, sizeText } from './review-rules';
import { TravelReview } from './TravelReview';

const PHASE: Record<MovePhase | 'check', string> = {
  check: 'Checking the chat…',
  export: 'Reading the changes…',
  stage: 'Copying to a fresh worktree…',
  commit: 'Making the original read-only…',
  activate: 'Opening the chat…',
};

export interface HandOffReviewProps {
  to: { kind: 'worker' | 'member'; name: string };
  git: MoveReview['git'];
  rows: PrivateForkRow[];
  /** What the chat's agent scheduled, which ends with the move. */
  scheduled?: string[];
  nextStep?: string;
  phase?: MovePhase | 'check';
  busy?: boolean;
  confirm: () => void;
  back: () => void;
  cancel: () => void;
}

function branchLine(git: MoveReview['git']) {
  const branch = git.branch ? `Branch ${git.branch}` : 'No branch checked out';
  const changed = git.commits.total + git.staged.total + git.unstaged.total > 0;
  return changed ? `${branch}, ${sizeText(git.payloadBytes)} of changes` : `${branch}, no Git changes to copy`;
}

export function HandOffReview(props: HandOffReviewProps) {
  const { to, git, phase, busy = false } = props;
  const tooLarge = sizeProblem(git);
  const locked = phase === 'commit' || phase === 'activate';
  return (
    <>
      <div
        className="flex min-h-0 min-w-0 flex-col gap-3 overflow-auto scroll-fade-y"
        data-testid="hand-off-review-body"
      >
        <ProblemAlert problem={tooLarge} />
        <p className="text-sm">{branchLine(git)}</p>
        {props.nextStep && to.kind === 'worker' && (
          <p className="text-sm" data-testid="hand-off-next-step">
            The agent carries on there with: {props.nextStep}
          </p>
        )}
        <TravelReview git={git} rows={props.rows} scheduled={props.scheduled} />
        <p className="text-xs text-muted-foreground">Your sign-ins and private memory are not copied.</p>
      </div>
      {phase && (
        <p role="status" className="text-sm text-muted-foreground">
          {PHASE[phase]}
        </p>
      )}
      <DialogFooter>
        {phase ? (
          <Button variant="outline" onClick={props.cancel} disabled={locked} data-testid="hand-off-cancel">
            Cancel
          </Button>
        ) : (
          <Button variant="outline" onClick={props.back} disabled={busy} data-testid="hand-off-back">
            Back
          </Button>
        )}
        <Button disabled={!!phase || busy || !!tooLarge} onClick={props.confirm} data-testid="hand-off-confirm">
          Hand off to {to.name}
        </Button>
      </DialogFooter>
    </>
  );
}
