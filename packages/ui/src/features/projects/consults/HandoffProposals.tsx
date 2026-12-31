import { useState } from 'react';
import { ArrowRightLeft, Lock } from 'lucide-react';
import { isOpenHandoff } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { HandoffElsewhere, HandoffProposal } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { FadeLabel } from '@/components/ui/fade-label';
import type { ConsultRow } from './ConsultReceipt';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import type { HomeRef } from '../placement/consult-links';
import { remoteHandoffConsult } from '../placement/remote-handoff';
import { useHandoffs } from './use-handoffs';

interface Props {
  port: number;
  home: HomeRef;
  coordinator: string;
  started: (row: ConsultRow) => void;
  /** Where the approved question's answer goes: after the newest message. */
  lastMessageId: () => string | undefined;
}

function workerName() {
  const worker = getActiveDaemon();
  return worker.kind === 'local' ? 'This Mac' : worker.label;
}

/** Why the bot can't be asked now. The approval stays possible, also later. */
function Offline({ elsewhere }: { elsewhere: HandoffElsewhere }) {
  const offline = useWorkerSessions((s) => s.workers[elsewhere.workerId]?.online === false);
  if (!offline) return null;
  return (
    <p data-testid="handoff-offline" className="text-meta text-warning">
      {elsewhere.workerName} is offline. Approve this when it’s back.
    </p>
  );
}

function Proposal({ row, coordinator, busy, decide }: ProposalProps) {
  const retry = row.status === 'approved';
  const { elsewhere } = row;
  return (
    <section
      aria-label={`${coordinator} proposes asking ${row.name}`}
      data-testid={`handoff-${row.id}`}
      className="my-3 flex min-w-0 flex-col gap-2 rounded-lg bg-card px-4 py-3 shadow-card"
    >
      <p className="flex min-w-0 items-center gap-1.5 text-meta text-muted-foreground">
        <ArrowRightLeft className="size-3 shrink-0" />
        <FadeLabel>
          {coordinator} proposes asking {row.name}
        </FadeLabel>
        <Lock className="size-3 shrink-0" />
        <span className="shrink-0">Private · {elsewhere?.workerName ?? workerName()}</span>
      </p>
      <blockquote className="border-l-2 border-border pl-3 text-body whitespace-pre-wrap wrap-anywhere">
        {row.question}
      </blockquote>
      <p className="text-meta text-muted-foreground">
        {retry
          ? `Approved, but ${row.name} didn’t start. Try again to send the same question once.`
          : `Only this question goes to ${row.name}, in a new session. Nothing runs until you approve.`}
      </p>
      {elsewhere && <Offline elsewhere={elsewhere} />}
      <div data-touch-answers className="flex gap-2">
        <Button
          size="sm"
          data-testid={`handoff-approve-${row.id}`}
          disabled={busy}
          onClick={() => decide(row, 'approve')}
        >
          {retry ? 'Try again' : 'Approve once'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          data-testid={`handoff-decline-${row.id}`}
          disabled={busy}
          onClick={() => decide(row, 'decline')}
        >
          Decline
        </Button>
      </div>
    </section>
  );
}

interface ProposalProps {
  row: HandoffProposal;
  coordinator: string;
  busy: boolean;
  decide: (row: HandoffProposal, decision: 'approve' | 'decline') => void;
}

/** Handoffs Home's coordinator proposed, each waiting for one decision. */
export function HandoffProposals({ port, home, coordinator, started, lastMessageId }: Props) {
  const { rows, busy, decide } = useHandoffs(port, home);
  const [declinedId, setDeclined] = useState<string>();
  function choose(row: HandoffProposal, decision: 'approve' | 'decline') {
    decide(row, decision, lastMessageId()).then(
      (done) => {
        if (done?.status === 'declined') setDeclined(done.id);
        if (!done?.chatId) return;
        const { botId, name, face, question, chatId, messageId } = done;
        started(remoteHandoffConsult(home, done) ?? { botId, name, face, question, chatId, messageId });
      },
      (error: unknown) =>
        mfToast.error(decision === 'approve' ? `Couldn’t ask ${row.name}` : 'Couldn’t decline', {
          description: error instanceof Error ? error.message : undefined,
        }),
    );
  }
  const declined = rows.find((r) => r.id === declinedId);
  return (
    <>
      {rows.filter(isOpenHandoff).map((row) => (
        <Proposal key={row.id} row={row} coordinator={coordinator} busy={busy !== undefined} decide={choose} />
      ))}
      {declined && (
        <p data-testid="handoff-declined" className="flex py-1.5 text-meta text-muted-foreground">
          <FadeLabel>
            You declined asking {declined.name}: {declined.question}
          </FadeLabel>
        </p>
      )}
    </>
  );
}
