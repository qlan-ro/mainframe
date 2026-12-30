import { HistoricalAgentSteps } from '@/features/chat/messages/turn/HistoricalAgentSteps';
import type { SubagentCall } from '@qlan-ro/mainframe-client-core/transcript/view-model/find-subagent-call';
import {
  hasEarlierSteps,
  resumedAgentId,
  subagentFact,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/subagent-facts';
import { AgentSteps } from '@/features/chat/messages/turn/AgentSteps';
import type { AgentWork } from '@/features/chat/messages/turn/agent-work';

export const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export function SubagentCallSteps({
  call,
  work,
  result,
  chatId,
  nativeAgentId,
  omitted,
}: {
  call: SubagentCall;
  work: AgentWork;
  result: string;
  chatId: string;
  nativeAgentId?: string | null;
  /** The oldest steps were left out of the copy (it is over the daemon's cap). */
  omitted: boolean;
}) {
  const steps = call.part.messages ?? [];
  const fact = subagentFact(call.part);
  const resumed = Boolean(resumedAgentId(call.part.result));
  // The tab shows every step: a card the transcript holds only the last steps of reads them from its history (#467).
  const earlier = hasEarlierSteps(call.part);
  const historical = resumed || earlier || (fact && work.outcome !== 'going');
  if (!historical && steps.length === 0) return null;
  const Content = historical ? HistoricalAgentSteps : AgentSteps;
  return (
    <>
      {omitted && !historical && (
        <p
          role="note"
          data-testid={`workspace-agent-steps-omitted-${call.part.toolCallId}`}
          className="text-xs text-muted-foreground"
        >
          Earlier steps are not shown.
        </p>
      )}
      <Content
        chatId={chatId}
        bare
        messages={steps}
        messageId={call.messageId}
        toolCallId={call.part.toolCallId}
        {...(historical
          ? // The same inputs as the card's row (`AgentRow`), so live steps join the pages on either list.
            {
              nativeAgentId,
              refreshOnOutcome: resumed || earlier,
              liveResume: resumed,
              livePreview: earlier && !resumed,
            }
          : {})}
        outcome={work.outcome}
        prompt={text((call.part.args as Record<string, unknown>)['prompt'])}
        result={result}
      />
    </>
  );
}
