/** One screen: where the chat goes, what goes along, and one button. It closes as the move begins. */
import { workerInSentence } from '@/lib/daemon/local-target';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { FadeLabel } from '@/components/ui/fade-label';
import { StateRow } from '@/features/shared/StateRow';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { ReviewContents } from './HandOffReview';
import type { HandOffRequest } from './hand-off-request';
import { acceptedProblem } from './make-way';
import { MoveChoose } from './MoveChoose';
import { ProblemAlert } from './ProblemAlert';
import { KeptHere } from './SecretFiles';
import { sizeProblem } from './review-rules';
import { useChatOffer, type ChatOffer } from './use-chat-offer';
import { useHandOff } from './use-hand-off';
import { targetLabel, type Target } from './use-hand-off-targets';

type HandOff = ReturnType<typeof useHandOff>;

/** An offer of this chat that handing off ends, or that nobody can end from here any more. */
function earlierOffer(sent: ChatOffer | undefined) {
  const status = sent?.offer.status;
  return {
    open: status === 'pending' ? sent : undefined,
    problem: sent && status === 'accepted' ? acceptedProblem(sent.to) : undefined,
  };
}

/** What handing off means for the chat, which has to be in view before the button is pressed. */
function intro(target: Target | undefined): string {
  if (!target) return 'Continue this session on another of your workers, or give it to someone in the project.';
  if (target.kind === 'member')
    return `${target.member.name} gets the whole session, including anything private quoted in it. What you do here until they accept goes along too. Once they take over, you keep a read-only entry that says who has it, and any sharing stops.`;
  return `The session continues in a fresh worktree on ${workerInSentence(target.worker.label)}. Your lists show it there from then on, and any sharing stops.`;
}

function Checking({ again }: { again: () => void }) {
  return (
    <div data-testid="hand-off-checking">
      <StateRow state="loading" message="Checking what goes along…" onRetry={again} testId="hand-off-checking-retry" />
    </div>
  );
}

/** What goes along with the choice above. */
function Contents({ handOff, withdraws, chatId }: { chatId: string; handOff: HandOff; withdraws?: string }) {
  const { plan, leftOut, keepHere, letGo } = handOff;
  const { shown, checking } = plan;
  const keeping = { files: leftOut, where: getActiveDaemon().label, keepHere, letGo };
  if (!checking && !shown) return <KeptHere keeping={keeping} checking={false} />;
  return (
    <>
      <Separator />
      {shown ? (
        <ReviewContents
          chatId={chatId}
          review={shown.plan.review}
          rows={shown.plan.rows}
          nextStep={shown.kind === 'worker' ? shown.plan.nextStep : undefined}
          unsent={shown.kind === 'member' && shown.plan.unsent}
          left={shown.kind === 'worker' ? shown.left : undefined}
          withdraws={withdraws}
          checking={checking}
          keeping={keeping}
        />
      ) : (
        <Checking again={plan.again} />
      )}
    </>
  );
}

function MainButton({ handOff, refused }: { handOff: HandOff; refused: boolean }) {
  const { choice, plan, there, clone, cloneFailed, sending, sendFailed, send } = handOff;
  if (clone)
    return (
      <Button busy={there.cloning} onClick={clone} data-testid="hand-off-clone">
        {cloneFailed ? 'Try again' : 'Clone'}
      </Button>
    );
  if (plan.problem)
    return (
      <Button onClick={plan.again} data-testid="hand-off-recheck">
        Check again
      </Button>
    );
  const { target } = choice;
  const tooLarge = plan.value && sizeProblem(plan.value.plan.review.git);
  const label = target ? `Hand off to ${targetLabel(target)}` : 'Hand off';
  return (
    <Button
      busy={sending}
      disabledReason={choice.missing}
      disabled={!plan.value || !!tooLarge || refused}
      onClick={send}
      className="min-w-0 max-w-full"
      data-testid="hand-off-confirm"
    >
      <FadeLabel>{sendFailed ? 'Try again' : label}</FadeLabel>
    </Button>
  );
}

export function HandOffDialog({ request, close }: { request: HandOffRequest; close: () => void }) {
  const earlier = earlierOffer(useChatOffer(request.chatId, request.localId));
  const handOff = useHandOff(request, earlier.open?.offer.id, close);
  const { choice, there, sending } = handOff;
  const holdOpen = (event: Event) => there.cloning && event.preventDefault();
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[85vh] flex-col gap-4 wrap-anywhere"
        onEscapeKeyDown={holdOpen}
        onInteractOutside={holdOpen}
        data-testid="hand-off-dialog"
      >
        <DialogHeader>
          <DialogTitle fade>Hand off “{request.title}”</DialogTitle>
          <DialogDescription>{intro(choice.target)}</DialogDescription>
        </DialogHeader>
        <ProblemAlert problem={earlier.problem ?? handOff.problem} />
        <div
          className="-mx-2 flex min-h-0 min-w-0 flex-col gap-5 overflow-auto scroll-fade-y px-2"
          data-testid="hand-off-review-body"
        >
          <MoveChoose
            request={request}
            choice={choice}
            cloning={there.progress}
            disabled={there.cloning || sending}
            reconnect={handOff.reconnect}
          />
          <Contents chatId={request.chatId} handOff={handOff} withdraws={earlier.open?.to} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close} data-testid="hand-off-cancel">
            Cancel
          </Button>
          <MainButton handOff={handOff} refused={!!earlier.problem} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
