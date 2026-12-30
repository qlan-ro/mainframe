/**
 * The agent asks to hand the chat off. Nothing moves until the owner confirms in the dialog.
 * The phone has no such dialog, so there the card can only be declined.
 */
import { workerInSentence } from '@/lib/daemon/local-target';
import { useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import type { MoveRequest } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import {
  GATE_BODY_INSET,
  GATE_BUTTON,
  GATE_OUTLINE,
  GATE_PRIMARY,
  GateActions,
  GateCardShell,
  GateHead,
} from '../chat/gates/shared/GateShell';
import { isTouchTranscript } from '../chat/transcript-density';
import { useHandOffAction } from '../session-actions/use-hand-off-action';
import { declineMoveRequest } from './move-requests';

function question({ target }: MoveRequest): string {
  if (!target) return 'Continue this session somewhere else?';
  return target.kind === 'member'
    ? `Hand this session to ${target.name}?`
    : `Continue this session on ${workerInSentence(target.name)}?`;
}

function HandOffButton({ request, busy }: { request: MoveRequest; busy: boolean }) {
  const { id: requestId, target, nextStep } = request;
  const action = useHandOffAction(request.chatId);
  const reason = action?.reason;
  return (
    <Button
      className={`${GATE_BUTTON} ${GATE_PRIMARY}`}
      disabled={busy || !action}
      disabledReason={reason}
      onClick={() => action?.run({ requestId, target, nextStep })}
      data-testid="move-request-hand-off"
    >
      Hand off…
    </Button>
  );
}

export default function MoveRequestCard({ request }: { request: MoveRequest }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const touch = isTouchTranscript();
  async function decline() {
    setBusy(true);
    setFailed(false);
    await declineMoveRequest(request.chatId, request.id).catch(() => setFailed(true));
    setBusy(false);
  }
  return (
    <GateCardShell data-testid={`move-request-${request.id}`}>
      <GateHead
        icon={<ArrowRightLeft className="size-4 text-accent-ink" />}
        eyebrow="Hand off"
        title={question(request)}
        titleClassName="wrap-anywhere"
        subtitle={request.reason}
      />
      {request.nextStep && (
        <p className={`${GATE_BODY_INSET} pr-4 pb-2 text-meta/[1.45] text-foreground wrap-anywhere`}>
          Next step there: {request.nextStep}
        </p>
      )}
      {touch && (
        <p className={`${GATE_BODY_INSET} pr-4 pb-2 text-meta/[1.45] text-muted-foreground`}>
          To hand it off, open this session in Mainframe on your computer.
        </p>
      )}
      <GateActions>
        {!touch && <HandOffButton request={request} busy={busy} />}
        <Button
          variant="outline"
          className={`${GATE_BUTTON} ${GATE_OUTLINE}`}
          busy={busy}
          error={failed ? 'Couldn’t save your answer.' : undefined}
          onClick={() => void decline()}
          data-testid="move-request-not-now"
        >
          Not now
        </Button>
      </GateActions>
    </GateCardShell>
  );
}
