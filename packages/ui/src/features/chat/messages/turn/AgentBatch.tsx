import { Bot } from 'lucide-react';
import { createContext, useContext, type ReactNode } from 'react';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { resolveToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import type { Step } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { RowDisclosure } from './RowDisclosure';
import { useRowOpen } from './use-row-open';
import { useTurnSelector } from './turn-context';
import { useTranscriptScope } from './transcript-scope';

const Batched = createContext(false);

/** What a row of the batch says: its task first and who does it after, since the batch's own row said "agents". */
export function useBatchedWords(row: { verb: string; target?: string; where?: string }, who?: string) {
  const listed = useContext(Batched) && !!row.target;
  return listed ? { verb: row.target!, where: who, listed } : { ...row, listed };
}

export function agentCall(step: Step): ToolPart | undefined {
  if (step.type !== 'single' || step.unit.part.type !== 'tool-call') return;
  const part = step.unit.part;
  if (['subagent', 'delegate'].includes(toolKind(part.toolName))) return part;
}

export function AgentBatch({ steps, children }: { steps: readonly Step[]; children: (step: Step) => ReactNode }) {
  const { pendingToolIds } = useTranscriptScope();
  const parts = steps.map((step) => agentCall(step)!);
  const states = useTurnSelector(
    ({ children: work }) =>
      parts
        .map((part) => {
          const id = part.toolCallId;
          if (work.failed.has(id)) return 'failed';
          if (work.unknown.has(id)) return 'unknown';
          return work.byCall.get(id) ?? work.outcomes.get(id) ?? resolveToolStatus(part, pendingToolIds);
        })
        .join(','),
    '',
  ).split(',');
  const counts = new Map<string, number>();
  for (const state of states) {
    const label = ['completed', 'success'].includes(state)
      ? 'done'
      : ['needs-you', 'awaiting-approval'].includes(state)
        ? 'needs you'
        : state;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const rowKey = 'group:' + steps[0]!.key;
  const defaultOpen = counts.has('running') || counts.has('needs you');
  const { open } = useRowOpen(rowKey, defaultOpen);
  const failed = steps.filter((_, index) => states[index] === 'failed');
  const label = 'Started ' + steps.length + ' agents';
  const parted = Array.from(counts, ([name, n]) => ({ name, words: n + ' ' + name }));
  const detail = parted.map(({ words }) => words).join(', ');
  return (
    <Batched value>
      <RowDisclosure
        rowKey={rowKey}
        testId={'chat-agent-batch-' + parts[0]!.toolCallId}
        name={label + ', ' + detail}
        verb={label}
        receipt={parted.map(({ name, words }, index) => (
          <span key={name} className={name === 'failed' ? 'text-fail' : undefined}>
            {index > 0 && <span className="text-muted-foreground">, </span>}
            {words}
          </span>
        ))}
        icon={<Bot />}
        anchor={{ 'data-activity-group': parts.map((p) => p.toolCallId).join(' ') }}
        defaultOpen={defaultOpen}
      >
        {steps.map(children)}
      </RowDisclosure>
      {!open && failed.length > 0 && (
        <div className="ml-[calc(--spacing(2)-1px)] border-l pl-4">{failed.map(children)}</div>
      )}
    </Batched>
  );
}
