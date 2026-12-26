import { useState } from 'react';
import type { CredentialRequest } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Name } from './Name';
import { RequestOrigin } from './RequestTitle';
import { declineRequest, useWaitingRequests } from './requests';
import { reviewRequest } from './review-request';

export function SessionRequests({ chatId }: { chatId: string | null }) {
  const requests = useWaitingRequests().filter((r) => chatId && r.grant?.chatId === chatId);
  if (!requests.length) return null;
  return (
    <div className="mb-2 grid max-h-60 gap-2 overflow-auto">
      {requests.map((request) => (
        <RequestCard key={request.id} request={request} />
      ))}
    </div>
  );
}

function RequestCard({ request }: { request: CredentialRequest }) {
  const { pending, failed, decline } = useDecline(request.id);
  return (
    <section
      aria-label="Credential permission"
      className="grid gap-1 rounded-lg border border-warning-border px-3 py-2 text-body"
    >
      <p className="text-meta text-warning">Permission</p>
      <p className="font-medium">
        Use <Name text={request.credential?.name ?? ''} quoted />?
      </p>
      <p className="wrap-anywhere text-ink-secondary">
        {request.grant?.access === 'read' ? 'Read only' : 'Read and write'} on {request.credential?.hosts.join(', ')}.
      </p>
      {request.grant?.send && (
        <p className="line-clamp-2 font-mono text-meta break-all text-ink-secondary">{request.grant.send}</p>
      )}
      <p className="text-meta text-muted-foreground">
        Review in a separate window. <RequestOrigin request={request} />
      </p>
      {failed && (
        <p role="alert" className="text-fail">
          Couldn’t decline the request. Try again.
        </p>
      )}
      <div className="mt-1 flex gap-2">
        <Button
          size="xs"
          data-testid={'credential-review-' + request.id}
          disabled={pending}
          onClick={() => void reviewRequest(request.id)}
        >
          Review
        </Button>
        <Button
          size="xs"
          variant="outline"
          data-testid={'credential-decline-' + request.id}
          busy={pending}
          onClick={() => void decline()}
        >
          Decline
        </Button>
      </div>
    </section>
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
