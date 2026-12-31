/**
 * An automation an assistant proposed: a card to confirm while it waits, then the automation as it is now. The worker
 * keeps the decision, so a reload, another window and the phone show the same.
 */
import { useContext, useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import type { AutomationProposal, AutomationSummary } from '@qlan-ro/mainframe-types';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { proposedAutomation } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { BoltIcon } from '@/components/ui/glyphs';
import { cn } from '@/lib/utils';
import { useAutomationsNav } from '@/features/automations/data/use-automations-nav';
import { useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { deriveAutomationRows } from '@/features/automations/sidebar-list/automation-row-view';
import {
  AutomationMenu,
  openMenuByKey,
  useAutomationActions,
} from '@/features/automations/sidebar-list/AutomationMenu';
import { NativeMessageActions } from '@/features/chat/messages/native-message-actions';
import { useOwnChatState } from '@/features/chat/runtime/own-chat-state';
import { ProposalCard } from './ProposalCard';
import { readAutomations, useProposal } from './proposals';
import { whenOf } from './words';

interface StandingProps {
  automation: AutomationSummary;
  project?: string;
}

function Standing({ automation: { name, enabled, definition }, project }: StandingProps) {
  const line = [enabled ? whenOf(definition) : 'Off', project && `in ${project}`].filter(Boolean).join(' ');
  return (
    <>
      <BoltIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <FadeLabel className={cn('text-body font-medium', !enabled && 'text-muted-foreground')}>{name}</FadeLabel>
        <span className="text-meta text-muted-foreground tabular-nums">{line}</span>
      </span>
    </>
  );
}

const ROW =
  '-ml-(--mf-tr-outset) flex w-85 max-w-full min-w-0 items-center gap-3 rounded-[16px] border border-border bg-card px-3.5 py-2 text-left';

function open(id: string) {
  const { openHost, openDetails } = useAutomationsNav.getState();
  openHost();
  openDetails(id);
}

function OpenableCard({ automation, project, chatId }: StandingProps & { chatId: string }) {
  const card = useRef<HTMLButtonElement>(null);
  const runs = useAutomationsStore((s) => s.libraries.all?.runs);
  const interactions = useAutomationsStore((s) => s.interactions);
  const agents = useAutomationsStore((s) => s.waitingAgents);
  const row = deriveAutomationRows([automation], runs ?? [], interactions, agents)[0]!;
  const actions = useAutomationActions(row, {
    enabled: automation.enabled,
    onChanged: () => void readAutomations(chatId),
  });
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <button
          ref={card}
          type="button"
          data-testid={`automation-card-${automation.id}`}
          onClick={() => open(automation.id)}
          onKeyDown={openMenuByKey}
          className={cn(ROW, 'hover:bg-sidebar-accent focus-visible:focus-line')}
        >
          <Standing automation={automation} project={project} />
          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </ContextMenuTrigger>
      <AutomationMenu row={row} actions={actions} anchor={card} />
    </ContextMenu>
  );
}

function outcome({ name, action, status }: AutomationProposal): string {
  if (status === 'declined') return action === 'create' ? `${name}: not created` : `${name}: left as it was`;
  if (status === 'withdrawn') return `${name}: replaced by a newer suggestion`;
  return `${name}: deleted`;
}

export function AutomationCard({ part }: { part: ToolPart }) {
  const chatId = useOwnChatState((state) => state.chatConfig?.id);
  const proposal = useProposal(chatId, proposedAutomation(part));
  const onPhone = useContext(NativeMessageActions) !== null;
  if (!chatId || !proposal) return null;
  const { id, status, automation, project } = proposal;
  if (status === 'pending') return <ProposalCard proposal={proposal} chatId={chatId} />;
  if (status !== 'accepted' || !automation)
    return (
      <p data-testid={`automation-proposal-${id}`} data-status={status} className="text-body text-muted-foreground">
        {outcome(proposal)}
      </p>
    );
  // The phone has no screen for an automation.
  return onPhone ? (
    <div data-testid={`automation-card-${automation.id}`} className={ROW}>
      <Standing automation={automation} project={project} />
    </div>
  ) : (
    <OpenableCard automation={automation} project={project} chatId={chatId} />
  );
}
