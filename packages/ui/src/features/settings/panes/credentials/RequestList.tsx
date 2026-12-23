import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { problemText } from '@/features/credentials/problems';
import {
  declineRequest,
  openRequest,
  useCredentialRequests,
  type RequestState,
  type TrackedRequest,
} from '@/features/credentials/requests';
import { RequestOrigin, RequestTitle } from '@/features/credentials/RequestTitle';
import { cn } from '@/lib/utils';

const ENDED: Record<Exclude<RequestState, 'waiting'>, { label: string; text: string; className?: string }> = {
  approved: { label: 'Approved', text: 'The change is in effect.', className: 'text-success' },
  declined: { label: 'Declined', text: 'Nothing was changed.' },
  expired: { label: 'Expired', text: 'Nobody answered in ten minutes. Nothing was changed.' },
  failed: { label: 'Not approved', text: 'Something changed before it could be. Ask again.' },
  answered: { label: 'Answered', text: 'It was approved or declined on another device.' },
};

/** The requests of this worker: waiting ones first, then what became of the last ones. */
export function RequestList({
  workerId,
  worker,
  canApprove,
}: {
  workerId: string;
  worker: string;
  canApprove: boolean;
}) {
  const { workerId: owner, items } = useCredentialRequests();
  if (owner !== workerId || !items.length) return null;
  const waiting = items.filter((item) => item.state === 'waiting');
  const ended = items.filter((item) => item.state !== 'waiting').reverse();
  return (
    <section className="grid gap-1" data-testid="credentials-requests" aria-labelledby="credentials-requests-title">
      <h2 id="credentials-requests-title" className="text-sm font-semibold">
        {waiting.length ? 'Waiting for your approval' : 'Recent requests'}
      </h2>
      <ul className="divide-y divide-border">
        {[...waiting, ...ended].map((item) => (
          <RequestRow key={item.request.id} item={item} worker={worker} canApprove={canApprove} />
        ))}
      </ul>
    </section>
  );
}

function RequestRow({ item, worker, canApprove }: { item: TrackedRequest; worker: string; canApprove: boolean }) {
  const { request, state } = item;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ended = state === 'waiting' ? null : ENDED[state];

  async function run(action: (id: string) => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await action(request.id);
    } catch (error) {
      setProblem(problemText(error, worker));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3"
      data-testid={`credentials-request-${request.id}`}
    >
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-medium text-foreground">
          <RequestTitle request={request} />
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {ended ? ended.text : <RequestOrigin request={request} />}
        </p>
        {!ended && problem && (
          <p role="alert" className="mt-0.5 text-xs text-fail">
            {problem}
          </p>
        )}
      </div>
      {ended ? (
        <Badge variant="secondary" className={cn(ended.className)}>
          {ended.label}
        </Badge>
      ) : (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            data-testid={`credentials-decline-${request.id}`}
            onClick={() => void run(declineRequest)}
          >
            Decline
          </Button>
          {canApprove && (
            <Button
              size="sm"
              disabled={busy}
              data-testid={`credentials-review-${request.id}`}
              onClick={() => void run(openRequest)}
            >
              Review
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
