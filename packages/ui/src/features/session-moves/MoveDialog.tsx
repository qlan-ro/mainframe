import { workerInSentence } from '@/lib/daemon/local-target';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { HandOffRequest } from './hand-off-request';
import { acceptedProblem } from './make-way';
import { HandOffReview } from './HandOffReview';
import { MoveChoose } from './MoveChoose';
import { ProblemAlert } from './ProblemAlert';
import { useMoveStatus } from './status';
import { useChatOffer, type ChatOffer } from './use-chat-offer';
import { useMoveDialog, type MoveStep } from './use-move-dialog';
import { usePersonHandOff } from './use-person-hand-off';

type Move = ReturnType<typeof useMoveDialog>;
type Person = ReturnType<typeof usePersonHandOff>;

function Done({ step, move }: { step: MoveStep & { kind: 'done' }; move: Move }) {
  const { outcome } = step;
  const here = getActiveDaemon().label;
  const [busy, setBusy] = useState(false);
  const confirmed = useMoveStatus(step.plan.chatId);
  const committed = outcome.kind === 'committed' || confirmed?.moveId === outcome.link.moveId;
  async function goOn() {
    setBusy(true);
    await (committed ? move.open(outcome.link) : move.recheck(outcome.link));
    setBusy(false);
  }
  return (
    <>
      <DialogDescription data-testid="hand-off-done">
        {committed
          ? 'The chat was handed off, but it didn’t open yet. You can open it from the original at any time.'
          : `The connection to ${workerInSentence(here)} dropped, so it isn’t clear yet whether the chat moved. Nothing is lost. Check again when ${workerInSentence(here)} is back.`}
      </DialogDescription>
      <DialogFooter>
        <Button variant="outline" onClick={move.cancel} data-testid="hand-off-close">
          Close
        </Button>
        <Button disabled={busy} onClick={() => void goOn()} data-testid="hand-off-retry">
          {committed ? (busy ? 'Opening…' : 'Open chat') : busy ? 'Checking…' : 'Check again'}
        </Button>
      </DialogFooter>
    </>
  );
}

/** An offer of this chat that confirming ends, or that nobody can end from here any more. */
function earlierOffer(sent: ChatOffer | undefined) {
  const status = sent?.offer.status;
  return {
    open: status === 'pending' ? sent : undefined,
    problem: sent && status === 'accepted' ? acceptedProblem(sent.to) : undefined,
  };
}
type Earlier = ReturnType<typeof earlierOffer>;

function PersonReview({ person, earlier, close }: { person: Person; earlier: Earlier; close: () => void }) {
  const { plan } = person;
  if (!plan) return null;
  return (
    <HandOffReview
      to={{ kind: 'member', name: plan.member.name }}
      review={plan.review}
      rows={plan.rows}
      withdraws={earlier.open?.to}
      unsent={plan.unsent}
      busy={person.busy}
      refused={!!earlier.problem}
      confirm={() => void person.send(plan, earlier.open?.offer.id)}
      back={person.back}
      cancel={close}
    />
  );
}

interface MoveReviewStepProps {
  move: Move;
  step: MoveStep & { kind: 'review' | 'moving' };
  earlier: Earlier;
}

function MoveReviewStep({ move, step, earlier }: MoveReviewStepProps) {
  const { plan } = step;
  return (
    <HandOffReview
      to={{ kind: 'worker', name: move.client?.label ?? 'the other worker' }}
      review={plan.review}
      rows={plan.rows}
      withdraws={earlier.open?.to}
      nextStep={plan.nextStep}
      phase={step.kind === 'moving' ? step.phase : undefined}
      refused={!!earlier.problem}
      confirm={() => void move.confirm(plan, earlier.open?.offer.id)}
      back={move.back}
      cancel={move.cancel}
    />
  );
}

/** What the step means for the chat, which has to be in view before it is confirmed. */
function intro({ step, client }: Move, { plan }: Person): string {
  if (plan)
    return `${plan.member.name} gets the whole conversation, including anything private quoted in it. What you do here until they accept goes along too. Once they take over, you keep a read-only entry that says who has it, and any sharing stops.`;
  if (step.kind === 'choose')
    return 'Continue this chat on another of your workers, or give it to someone in the project.';
  return `The chat continues in a fresh worktree on ${workerInSentence(client?.label ?? 'the other worker')}. Your lists show it there from then on, and any sharing stops.`;
}

export function HandOffDialog({ request, close }: { request: HandOffRequest; close: () => void }) {
  const move = useMoveDialog(request, close);
  const person = usePersonHandOff(request, close);
  const earlier = earlierOffer(useChatOffer(request.chatId, request.localId));
  const { step } = move;
  const problem = step.kind === 'done' || step.kind === 'moving' ? undefined : earlier.problem;
  return (
    <Dialog open onOpenChange={(open) => !open && move.cancel()}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 wrap-anywhere" data-testid="hand-off-dialog">
        <DialogHeader>
          <DialogTitle className="pr-6">Hand off “{request.title}”</DialogTitle>
          {step.kind !== 'done' && <DialogDescription>{intro(move, person)}</DialogDescription>}
        </DialogHeader>
        <ProblemAlert problem={problem ?? move.error ?? person.error} />
        {person.plan && <PersonReview person={person} earlier={earlier} close={close} />}
        {!person.plan && step.kind === 'choose' && (
          <MoveChoose
            request={request}
            client={move.client}
            failed={move.failed}
            busy={person.busy}
            cloning={move.cloning}
            connect={move.connect}
            reviewMove={move.review}
            reviewPerson={person.review}
            cancel={move.cancel}
          />
        )}
        {(step.kind === 'review' || step.kind === 'moving') && (
          <MoveReviewStep move={move} step={step} earlier={earlier} />
        )}
        {step.kind === 'done' && <Done step={step} move={move} />}
      </DialogContent>
    </Dialog>
  );
}
