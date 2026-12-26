import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useNow } from '@/lib/use-now';
import type { ActionCatalogEntry, AutomationInteractionSummary, AutomationTimelineEntry } from '../contract';
import { RunInlineForm } from './RunInlineForm';
import { RunRow } from './RunRow';
import { RunResult, resultLines } from './RunResult';
import { formatDuration, isKeptGoing, nodeLabel, type StepNode } from './run-timeline';
import type { RowState } from './status-meta';

export interface RunRowContext {
  catalog: ActionCatalogEntry[];
  interactions: AutomationInteractionSummary[];
  onOpenChat: (chatId: string) => void;
  onInteractionSubmitted: () => void;
  onEditStep?: (id: string, reason: string) => void;
  waitingChats?: Set<string>;
}

export function rowState(entry: AutomationTimelineEntry, waitingChats?: Set<string>): RowState {
  if (entry.status !== 'waiting' && entry.status !== 'running') return entry.status;
  if (entry.kind === 'ask_me' && entry.status === 'waiting') return 'attention';
  if (entry.kind === 'ask_agent') return entry.chatId && waitingChats?.has(entry.chatId) ? 'attention' : 'running';
  return entry.status;
}

function Duration({ entry, live }: { entry: AutomationTimelineEntry; live: boolean }) {
  const now = useNow(live, 1000);
  return (
    <span className="text-muted-foreground tabular-nums">
      {formatDuration(entry.startedAt, entry.finishedAt ?? (live ? now : undefined))}
    </span>
  );
}

function Details({
  node,
  context,
  lines,
  id,
}: {
  node: StepNode;
  context: RunRowContext;
  lines: string[];
  id: string;
}) {
  const { error, chatId } = node.entry;
  return (
    <>
      {lines.length > 0 && <RunResult lines={lines} testId={`${id}-output`} />}
      <RawOutput raw={node.entry.outputPreview} id={id} />
      {error && (
        <div data-testid={`${id}-error`} className="text-body wrap-anywhere text-fail">
          {error.split('\n')[0]}
          {error.includes('\n') && (
            <details>
              <summary data-testid={`${id}-details`}>Details</summary>
              <pre className="whitespace-pre-wrap">{error}</pre>
            </details>
          )}
          {node.step && context.onEditStep && (
            <Button
              variant="outline"
              size="xs"
              className="ml-2"
              data-testid={`${id}-edit`}
              onClick={() => context.onEditStep?.(node.entry.stepId, error)}
            >
              Edit this step
            </Button>
          )}
        </div>
      )}
      {chatId && (
        <Button variant="outline" size="xs" data-testid={`${id}-chat`} onClick={() => context.onOpenChat(chatId)}>
          Open session
        </Button>
      )}
    </>
  );
}

interface Props {
  node: StepNode;
  context: RunRowContext;
  prefix?: string;
}
export function RunStepRow({ node, context, prefix = '' }: Props) {
  const { entry } = node;
  const id = `automations-run-step-${node.ref}`;
  const state = rowState(entry, context.waitingChats);
  const [choice, setChoice] = useState<{ state: RowState; open: boolean }>();
  const open =
    choice?.state === state ? choice.open : state === 'failed' || state === 'attention' || state === 'running';
  const interaction =
    state === 'attention'
      ? context.interactions.find((i) => i.id === entry.interactionId && i.status === 'pending')
      : undefined;
  const lines = resultLines(node);
  const hasDetails = !!(lines.length || entry.error || entry.chatId);
  return (
    <RunRow
      testId={id}
      status={state}
      agentId={entry.chatId ?? undefined}
      label={prefix + (interaction?.title || nodeLabel(node, context.catalog))}
      keptGoing={isKeptGoing(node)}
      open={open}
      toggle={hasDetails ? () => setChoice({ state, open: !open }) : undefined}
      preview={open ? undefined : lines[0]?.split('\n')[0]}
      trailing={<Duration entry={entry} live={state === 'running'} />}
    >
      {interaction && (
        <RunInlineForm
          key={interaction.id}
          interaction={interaction}
          onSubmitted={context.onInteractionSubmitted}
          testId={`${id}-form`}
        />
      )}
      {open && hasDetails && <Details node={node} lines={lines} id={id} context={context} />}
    </RunRow>
  );
}

function RawOutput({ raw, id }: { raw?: string; id: string }) {
  return (
    <>
      {' '}
      {raw && (
        <details className="text-meta text-muted-foreground">
          <summary className="cursor-pointer focus-visible:focus-line-inset" data-testid={id + '-raw'}>
            Details
          </summary>
          <pre className="whitespace-pre-wrap wrap-anywhere">{raw}</pre>
        </details>
      )}
    </>
  );
}
