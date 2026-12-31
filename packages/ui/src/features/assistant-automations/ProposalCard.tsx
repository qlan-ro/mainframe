/** What an assistant proposes to do with an automation, until the person decides on it. */
import { useState, type ReactNode } from 'react';
import { Clock, Folder } from 'lucide-react';
import type { AutomationProposal, AutomationProposalAction } from '@qlan-ro/mainframe-types';
import type { ProposalDecision } from '@qlan-ro/mainframe-client-core/api/assistant-automations';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { BoltIcon } from '@/components/ui/glyphs';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { decideProposal } from './proposals';
import { Changed, questionOf, whenOf } from './words';

export const CARD =
  '-ml-(--mf-tr-outset) flex w-85 max-w-full min-w-0 rounded-[16px] border border-border bg-card px-3.5';

const ACCEPT: Record<AutomationProposalAction, string> = {
  create: 'Create',
  change: 'Save',
  turn_on: 'Turn on',
  turn_off: 'Turn off',
  delete: 'Delete',
};
const FAILED: Record<AutomationProposalAction, string> = {
  create: 'Couldn’t create the automation',
  change: 'Couldn’t save the automation',
  turn_on: 'Couldn’t turn it on',
  turn_off: 'Couldn’t turn it off',
  delete: 'Couldn’t delete the automation',
};

function Fact({ icon: Icon, children }: { icon: typeof Clock; children: ReactNode }) {
  return (
    <div className="flex min-w-0 gap-3">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
    </div>
  );
}

function Contents({ input, before, action, project }: AutomationProposal) {
  if (!input) return null;
  const what = questionOf(input);
  return (
    <>
      {what && (
        <p className="ml-7 max-h-60 overflow-y-auto whitespace-pre-wrap text-ink-secondary wrap-anywhere">
          <Changed before={before && questionOf(before)} after={what} />
        </p>
      )}
      <Fact icon={Clock}>
        <Changed before={before && whenOf(before.definition)} after={whenOf(input.definition)} />
      </Fact>
      {action === 'create' && project && <Fact icon={Folder}>{project}</Fact>}
    </>
  );
}

function useDecision({ id, action }: AutomationProposal, chatId: string) {
  const [busy, setBusy] = useState<ProposalDecision>();
  async function decide(decision: ProposalDecision) {
    if (busy) return;
    setBusy(decision);
    try {
      await decideProposal(chatId, id, decision);
    } catch (error) {
      mfToast.error(decision === 'accept' ? FAILED[action] : 'Couldn’t decline', {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(undefined);
    }
  }
  return { busy, decide };
}

export function ProposalCard({ proposal, chatId }: { proposal: AutomationProposal; chatId: string }) {
  const { id, action, name, input, before, changed } = proposal;
  const { busy, decide } = useDecision(proposal, chatId);
  return (
    <section
      aria-label={`${ACCEPT[action]}: ${input?.name ?? name}`}
      data-testid={`automation-proposal-${id}`}
      className={cn(CARD, 'flex-col gap-1.5 py-3 text-body')}
    >
      <div className="flex min-w-0 items-center gap-3">
        <BoltIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <FadeLabel className="text-body font-medium">
          <Changed before={before?.name} after={input?.name ?? name} />
        </FadeLabel>
      </div>
      <Contents {...proposal} />
      {changed && (
        <p data-testid={`automation-proposal-changed-${id}`} className="pl-7 text-muted-foreground">
          This automation has changed since. Ask for it again.
        </p>
      )}
      <div data-touch-answers className="flex gap-2 pt-1.5 pl-7">
        {!changed && (
          <Button
            variant={action === 'delete' ? 'destructive' : 'default'}
            busy={busy === 'accept'}
            disabled={busy !== undefined}
            data-testid={`automation-proposal-accept-${id}`}
            onClick={() => void decide('accept')}
          >
            {ACCEPT[action]}
          </Button>
        )}
        <Button
          variant="ghost"
          className="text-ink-secondary"
          busy={busy === 'decline'}
          disabled={busy !== undefined}
          data-testid={`automation-proposal-decline-${id}`}
          onClick={() => void decide('decline')}
        >
          Not now
        </Button>
      </div>
    </section>
  );
}
