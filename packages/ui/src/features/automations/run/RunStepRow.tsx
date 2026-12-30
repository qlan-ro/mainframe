import { useState } from 'react';
import { MessageSquare, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNow } from '@/lib/use-now';
import type {
  ActionCatalogEntry,
  AutomationDefinition,
  AutomationInteractionSummary,
  AutomationTimelineEntry,
} from '../contract';
import { RunInlineForm } from './RunInlineForm';
import { RunRow, StateMark } from './RunRow';
import { readResult, type StepResult } from './run-result';
import { RunResult } from './RunResult';
import { RunSent } from './RunSent';
import { formatDuration, isKeptGoing, nodeLabel, type StepNode } from './run-timeline';
import type { RowState } from './status-meta';
import type { WholeResults } from './use-whole-results';

export interface RunRowContext {
  catalog: ActionCatalogEntry[];
  interactions: AutomationInteractionSummary[];
  onOpenChat: (chatId: string) => void;
  onInteractionSubmitted: () => void;
  onEditStep?: (id: string, reason: string) => void;
  waitingChats?: Set<string>;
  definition?: AutomationDefinition;
  whole?: WholeResults;
}

export function rowState(entry: AutomationTimelineEntry, waitingChats?: Set<string>): RowState {
  if (entry.status !== 'waiting' && entry.status !== 'running') return entry.status;
  if (entry.kind === 'ask_me' && entry.status === 'waiting') return 'attention';
  if (entry.kind === 'ask_agent') return entry.chatId && waitingChats?.has(entry.chatId) ? 'attention' : 'running';
  return entry.status;
}

function Duration({ entry, live }: { entry: AutomationTimelineEntry; live: boolean }) {
  const now = useNow(live, 1000);
  const time = formatDuration(entry.startedAt, entry.finishedAt ?? (live ? now : undefined));
  return time && <span className="text-muted-foreground tabular-nums">{time}</span>;
}

function Details({
  node,
  context,
  result,
  id,
}: {
  node: StepNode;
  context: RunRowContext;
  result: StepResult;
  id: string;
}) {
  const { error, chatId } = node.entry;
  return (
    <>
      {result.lines.length > 0 && (
        <RunResult
          {...result}
          whole={context.whole?.byRef[node.ref]}
          load={() => context.whole?.load(node.ref)}
          testId={`${id}-output`}
        />
      )}
      <RawOutput raw={result.raw} id={id} />
      {error && <StepError error={error} id={id} />}
      {!!node.entry.sent?.length && <RunSent sent={node.entry.sent} step={node.step} context={context} id={id} />}
      <div className="flex flex-wrap gap-2 py-1 empty:hidden">
        {error && node.step && context.onEditStep && (
          <Button
            variant="outline"
            size="xs"
            data-testid={`${id}-edit`}
            onClick={() => context.onEditStep?.(node.entry.stepId, error)}
          >
            <Pencil />
            Edit this step
          </Button>
        )}
        {chatId && (
          <Button variant="outline" size="xs" data-testid={`${id}-chat`} onClick={() => context.onOpenChat(chatId)}>
            <MessageSquare />
            Open session
          </Button>
        )}
      </div>
    </>
  );
}

interface Props {
  node: StepNode;
  context: RunRowContext;
  /** The pass or branch this step belongs to. */
  place?: string;
}
export function RunStepRow({ node, context, place }: Props) {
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
  if (interaction) {
    return (
      <div data-testid={id} className="flex items-start gap-2 py-1.5">
        <StateMark status={state} className="mt-3.5" />
        <div className="min-w-0 flex-1">
          <RunInlineForm
            key={interaction.id}
            interaction={interaction}
            place={place}
            onSubmitted={context.onInteractionSubmitted}
            testId={`${id}-form`}
          />
        </div>
      </div>
    );
  }
  const result = readResult(node);
  const { lines } = result;
  const hasDetails = !!(lines.length || entry.error || entry.sent?.length || entry.chatId);
  return (
    <RunRow
      testId={id}
      status={state}
      agentId={entry.chatId ?? undefined}
      label={(place ? place + ' · ' : '') + nodeLabel(node, context.catalog)}
      keptGoing={isKeptGoing(node)}
      open={open}
      toggle={hasDetails ? () => setChoice({ state, open: !open }) : undefined}
      preview={
        open ? undefined : entry.kind === 'ask_me' ? lines.join(' · ') : lines[0]?.split('\n')[0]?.replace(/^#+ /, '')
      }
      trailing={<Duration entry={entry} live={state === 'running'} />}
    >
      {open && hasDetails && <Details node={node} result={result} id={id} context={context} />}
    </RunRow>
  );
}

function StepError({ error, id }: { error: string; id: string }) {
  return (
    <div data-testid={`${id}-error`} className="flex flex-wrap gap-x-3 text-body wrap-anywhere text-fail">
      {error.split('\n')[0]}
      {error.includes('\n') && (
        <details className="text-muted-foreground open:basis-full">
          <summary className="cursor-pointer focus-visible:focus-line-inset" data-testid={`${id}-details`}>
            Details
          </summary>
          <pre className="whitespace-pre-wrap">{error.slice(error.indexOf('\n') + 1)}</pre>
        </details>
      )}
    </div>
  );
}

function RawOutput({ raw, id }: { raw?: string; id: string }) {
  if (!raw) return null;
  return (
    <details className="text-meta text-muted-foreground">
      <summary className="cursor-pointer focus-visible:focus-line-inset" data-testid={id + '-raw'}>
        Details
      </summary>
      <pre className="whitespace-pre-wrap wrap-anywhere">{raw}</pre>
    </details>
  );
}
