import { Bot } from 'lucide-react';
import type { ReactNode } from 'react';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { resolveToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import type { Step } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { RowDisclosure, TRACE_GUIDE } from './RowDisclosure';
import { useRowOpen } from './use-row-open';
import { useTurnSelector } from './turn-context';
import { useTranscriptScope } from './transcript-scope';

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
  const detail = Array.from(counts, ([name, n]) => n + ' ' + name).join(', ');
  return (
    <>
      <RowDisclosure
        rowKey={rowKey}
        testId={'chat-agent-batch-' + parts[0]!.toolCallId}
        name={label + ', ' + detail}
        verb={label}
        receipt={detail}
        icon={<Bot />}
        anchor={{ 'data-activity-group': parts.map((p) => p.toolCallId).join(' ') }}
        defaultOpen={defaultOpen}
      >
        {steps.map(children)}
      </RowDisclosure>
      {!open && failed.length > 0 && <div className={TRACE_GUIDE}>{failed.map(children)}</div>}
    </>
  );
}
