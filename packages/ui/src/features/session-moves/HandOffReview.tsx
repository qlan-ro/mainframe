import type { ReactNode } from 'react';
import type { PrivateForkRow } from '@qlan-ro/mainframe-types';
import type { UnseenContent } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { TriangleAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { FadeLabel } from '@/components/ui/fade-label';
import type { LeftBehind } from '../sessions/new-thread/unsent-in-chat';
import { ProblemAlert } from './ProblemAlert';
import { sizeProblem } from './review-rules';
import type { Keeping } from './SecretFiles';
import { TravelReview } from './TravelReview';
import { Unseen } from './Unseen';

interface ReviewContentsProps {
  chatId: string;
  review: Pick<MoveReview, 'git' | 'scheduled' | 'losses'>;
  rows: PrivateForkRow[];
  /** What came up since the sender offered the chat. */
  unseen?: UnseenContent;
  /** Who has an open offer of the chat, which this ends. */
  withdraws?: string;
  /** The composer holds a message that won't go along. */
  unsent?: boolean;
  /** What a message that goes along to another worker leaves here, or may lose on the way. */
  left?: LeftBehind;
  nextStep?: string;
  /** Something was changed, and the answer for that is on its way. */
  checking?: boolean;
  keeping?: Keeping;
}

function StaysHere({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <Alert className="border-warning-border bg-warning-surface" data-testid={testId}>
      <TriangleAlert className="text-warning" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="text-foreground">{children}</AlertDescription>
    </Alert>
  );
}

/** One note, whether the message leaves something here, may lose its files on the way, or both. */
function LeftHere({ stays, filesAtRisk }: LeftBehind) {
  const risk = filesAtRisk && (
    <p className="text-sm" data-testid="hand-off-unsent-files">
      If you quit Mainframe before the session arrives, your unsent message loses{' '}
      {filesAtRisk === 'all' ? 'its attachments' : 'some of its attachments'}.
    </p>
  );
  if (!stays) return risk;
  return (
    <StaysHere title={`Not going along with your message: ${stays}`} testId="hand-off-stays">
      <p>They belong to the files here. Send the message first if the agent needs them.</p>
      {risk}
    </StaysHere>
  );
}

export function ReviewContents(props: ReviewContentsProps) {
  const { review, rows, unseen, withdraws, unsent, left, nextStep, checking = false, keeping } = props;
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
        <StaysHere title="Your unsent message doesn’t go along" testId="hand-off-unsent">
          Send or copy it first if you still need it.
        </StaysHere>
      )}
      {left && <LeftHere {...left} />}
      <TravelReview
        chatId={props.chatId}
        {...review}
        rows={rows}
        nextStep={nextStep}
        keeping={keeping}
        checking={checking}
      />
    </div>
  );
}

interface HandOffReviewProps extends ReviewContentsProps {
  to: string;
  busy: boolean;
  failed: boolean;
  confirm: () => void;
  cancel: () => void;
}

/** The accepted chat once more, before it goes to the person who has it coming. */
export function HandOffReview({ to, busy, failed, confirm, cancel, ...contents }: HandOffReviewProps) {
  return (
    <>
      <div className="min-h-0 min-w-0 overflow-auto scroll-fade-y" data-testid="hand-off-review-body">
        <ReviewContents {...contents} />
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={cancel} data-testid="hand-off-cancel">
          Cancel
        </Button>
        <Button
          busy={busy}
          disabled={!!sizeProblem(contents.review.git)}
          onClick={confirm}
          className="min-w-0 max-w-full"
          data-testid="hand-off-confirm"
        >
          <FadeLabel>{failed ? 'Try again' : `Hand off to ${to}`}</FadeLabel>
        </Button>
      </DialogFooter>
    </>
  );
}
