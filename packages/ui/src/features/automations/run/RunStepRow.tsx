/** RunStepRow — one recorded step: its row, its Ask me form while it waits, and its output, error and chat on demand. */
import { useState } from 'react';
import { ChevronDown, ChevronRight, MessageSquare } from 'lucide-react';
import type { ActionCatalogEntry, AutomationInteractionSummary, AutomationTimelineEntry } from '../contract';
import { RunInlineForm } from './RunInlineForm';
import { RunRow } from './RunRow';
import { formatDuration, isKeptGoing, nodeLabel, type StepNode } from './run-timeline';

/** What every row needs besides its own node, passed down the tree unchanged. */
export interface RunRowContext {
  catalog: ActionCatalogEntry[];
  interactions: AutomationInteractionSummary[];
  onOpenChat: (chatId: string) => void;
  onInteractionSubmitted: () => void;
}

function DetailsToggle({ open, onToggle, testId }: { open: boolean; onToggle: () => void; testId: string }) {
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      data-testid={testId}
      aria-expanded={open}
      aria-label={open ? 'Hide details' : 'Show details'}
      onClick={onToggle}
      className="flex size-[28px] shrink-0 items-center justify-center rounded-[6px] text-muted-foreground hover:bg-accent"
    >
      <Chevron size={12} aria-hidden />
    </button>
  );
}

function StepDetails({
  entry,
  onOpenChat,
  testId,
}: {
  entry: AutomationTimelineEntry;
  onOpenChat: (chatId: string) => void;
  testId: string;
}) {
  const { outputPreview, error, chatId } = entry;
  return (
    <>
      {outputPreview && (
        <div
          data-testid={`${testId}-output`}
          className="mt-[7px] whitespace-pre-wrap rounded-md border-[0.5px] border-border bg-muted/50 px-[11px] py-[8px] font-mono text-xs leading-relaxed wrap-anywhere text-muted-foreground"
        >
          {outputPreview}
        </div>
      )}
      {error && (
        <div
          data-testid={`${testId}-error`}
          className="mt-[7px] rounded-md border-[0.5px] border-fail/30 bg-fail/6 px-[11px] py-[9px] text-xs leading-relaxed wrap-anywhere text-fail"
        >
          {error}
        </div>
      )}
      {chatId && (
        <button
          type="button"
          data-testid={`${testId}-chat`}
          onClick={() => onOpenChat(chatId)}
          className="mt-[7px] inline-flex h-[26px] items-center gap-1.5 rounded-md border-[0.5px] border-border px-[11px] text-xs font-semibold text-accent-ink hover:bg-accent"
        >
          <MessageSquare size={14} aria-hidden />
          Open agent chat
        </button>
      )}
    </>
  );
}

export interface RunStepRowProps {
  node: StepNode;
  context: RunRowContext;
  nested?: boolean;
  isLast?: boolean;
  /** Starts the row open whatever its status. By default only a waiting or failed step opens by itself. */
  defaultOpen?: boolean;
}

export function RunStepRow({ node, context, nested = false, isLast = true, defaultOpen }: RunStepRowProps) {
  const { entry } = node;
  const testId = `automations-run-step-${node.ref}`;
  const [open, setOpen] = useState(defaultOpen ?? (entry.status === 'waiting' || entry.status === 'failed'));
  const duration = formatDuration(entry.startedAt, entry.finishedAt);
  const interaction =
    entry.status === 'waiting'
      ? context.interactions.find((i) => i.id === entry.interactionId && i.status === 'pending')
      : undefined;

  return (
    <RunRow
      testId={testId}
      kind={entry.kind}
      status={entry.status}
      label={nodeLabel(node, context.catalog)}
      keptGoing={isKeptGoing(node)}
      nested={nested}
      isLast={isLast}
      trailing={
        <>
          {duration && <span className="font-mono text-xs text-muted-foreground">{duration}</span>}
          {(entry.outputPreview || entry.error || entry.chatId) && (
            <DetailsToggle open={open} onToggle={() => setOpen((o) => !o)} testId={`${testId}-toggle`} />
          )}
        </>
      }
    >
      {interaction && (
        <div className="mt-[9px]">
          <RunInlineForm
            interaction={interaction}
            onSubmitted={context.onInteractionSubmitted}
            testId={`${testId}-form`}
          />
        </div>
      )}
      {open && <StepDetails entry={entry} onOpenChat={context.onOpenChat} testId={testId} />}
    </RunRow>
  );
}
