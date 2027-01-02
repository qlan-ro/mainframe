import { useState } from 'react';
import { KeyRoundIcon } from 'lucide-react';
import type { CredentialRequest } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import {
  GATE_BODY_INSET,
  GATE_BUTTON,
  GATE_OUTLINE,
  GATE_PRIMARY,
  GateActions,
  GateCardShell,
  GateHead,
} from '@/features/chat/gates/shared/GateShell';
import { cn } from '@/lib/utils';
import { clock } from './RequestTitle';
import { declineRequest, useApprovedOn, useWaitingRequests } from './requests';
import { reviewRequest } from './review-request';

export function SessionRequests({ chatId }: { chatId: string | null }) {
  const requests = useWaitingRequests().filter((r) => chatId && r.grant?.chatId === chatId);
  if (!requests.length) return null;
  return (
    <div className="mb-2 grid max-h-60 gap-2 overflow-auto p-1">
      {requests.map((request) => (
        <RequestCard key={request.id} request={request} />
      ))}
    </div>
  );
}

function RequestCard({ request }: { request: CredentialRequest }) {
  const { pending, failed, decline } = useDecline(request.id);
  const { credential, grant } = request;
  const approveOn = useApprovedOn();
  return (
    <GateCardShell accent="warning" role="region" aria-label="Credential permission">
      <GateHead
        icon={<KeyRoundIcon className="size-3.5" />}
        tileClassName="bg-warning-dot/15 text-warning"
        eyebrow="Permission required"
        title={`Use “${credential?.name ?? ''}”`}
      />
      <div className={cn(GATE_BODY_INSET, 'grid gap-0.5 pr-4 pb-2 text-body')}>
        <p className="wrap-anywhere text-ink-secondary">
          {grant?.access === 'read' ? 'Read only' : 'Read and write'} on {credential?.hosts.join(', ')}.
        </p>
        {grant?.send && <p className="line-clamp-2 font-mono text-meta break-all text-ink-secondary">{grant.send}</p>}
        <p className="text-meta text-muted-foreground">
          {approveOn ? `Approve this on ${approveOn}.` : 'You approve it in a separate window.'} Expires at{' '}
          {clock(request.expiresAt)}.
        </p>
        {failed && (
          <p role="alert" className="text-fail">
            Couldn’t decline the request. Try again.
          </p>
        )}
      </div>
      <GateActions>
        {!approveOn && (
          <Button
            className={cn(GATE_BUTTON, GATE_PRIMARY)}
            data-testid={'credential-review-' + request.id}
            disabled={pending}
            onClick={() => void reviewRequest(request.id)}
          >
            Review
          </Button>
        )}
        <Button
          variant="outline"
          className={cn(GATE_BUTTON, GATE_OUTLINE)}
          data-testid={'credential-decline-' + request.id}
          busy={pending}
          onClick={() => void decline()}
        >
          Decline
        </Button>
      </GateActions>
    </GateCardShell>
  );
}

function useDecline(id: string) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function decline() {
    setPending(true);
    setFailed(false);
    try {
      await declineRequest(id);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return { pending, failed, decline };
}
