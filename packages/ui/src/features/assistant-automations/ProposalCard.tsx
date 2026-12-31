/** What an assistant proposes to do with an automation, asked like a permission until the person decides on it. */
import { useState } from 'react';
import type { AutomationProposal, AutomationProposalAction } from '@qlan-ro/mainframe-types';
import type { ProposalDecision } from '@qlan-ro/mainframe-client-core/api/assistant-automations';
import { Button } from '@/components/ui/button';
import { BoltIcon } from '@/components/ui/glyphs';
import { DELETE_WARNING } from '@/features/automations/sidebar-list/AutomationMenu';
import {
  GATE_BODY_INSET,
  GATE_BUTTON,
  GateActions,
  GateCardShell,
  GateHead,
} from '@/features/chat/gates/shared/GateShell';
import { visibleLine } from '@/features/chat/gates/visible-text';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { decideProposal } from './proposals';
import { Changed, questionOf, whenOf } from './words';

const ASKS: Record<AutomationProposalAction, string> = {
  create: 'New automation',
  change: 'Change automation',
  turn_on: 'Turn on automation',
  turn_off: 'Turn off automation',
  delete: 'Delete automation',
};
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

function Decisions({ proposal, chatId }: { proposal: AutomationProposal; chatId: string }) {
  const { id, action, changed } = proposal;
  const { busy, decide } = useDecision(proposal, chatId);
  const answer = (decision: ProposalDecision, words: string) => (
    <Button
      variant={decision === 'accept' && action === 'delete' ? 'destructive' : 'outline'}
      className={GATE_BUTTON}
      busy={busy === decision}
      disabled={busy !== undefined}
      data-testid={`automation-proposal-${decision}-${id}`}
      onClick={() => void decide(decision)}
    >
      {words}
    </Button>
  );
  return (
    <GateActions>
      {!changed && answer('accept', ACCEPT[action])}
      {answer('decline', 'Not now')}
    </GateActions>
  );
}

/** All of what runs, as it will be, with what a change takes out and puts in. */
export function ProposalCard({ proposal, chatId }: { proposal: AutomationProposal; chatId: string }) {
  const { id, action, input, automation, project, changed } = proposal;
  const name = visibleLine(input?.name ?? proposal.name);
  const shown = (input ?? automation)?.definition;
  const before = action === 'change' ? automation : undefined;
  const question = shown && questionOf(shown);
  return (
    <div className="mf-bot-request -ml-(--mf-tr-outset) max-w-90">
      <GateCardShell role="group" aria-label={`${ASKS[action]}: ${name}`} data-testid={`automation-proposal-${id}`}>
        <GateHead
          icon={<BoltIcon aria-hidden className="size-4 text-accent-ink" />}
          eyebrow={ASKS[action]}
          title={<Changed before={before && visibleLine(before.name)} after={name} />}
          subtitle={
            shown && (
              <>
                <Changed before={before && whenOf(before.definition)} after={whenOf(shown)} />
                {project && ` in ${project}`}
              </>
            )
          }
        />
        <div className={cn(GATE_BODY_INSET, 'flex flex-col gap-2 pr-4 pb-2 text-body wrap-anywhere')}>
          {question && (
            <p dir="ltr" className="stored-order whitespace-pre-wrap">
              <Changed before={before && questionOf(before.definition)} after={question} />
            </p>
          )}
          {action === 'delete' && <p className="text-muted-foreground">{DELETE_WARNING}</p>}
          {changed && (
            <p data-testid={`automation-proposal-changed-${id}`} className="text-muted-foreground">
              This automation has changed since. Ask for it again.
            </p>
          )}
        </div>
        <Decisions proposal={proposal} chatId={chatId} />
      </GateCardShell>
    </div>
  );
}
