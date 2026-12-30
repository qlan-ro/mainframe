import { useOnAgentPage } from '@/features/chat/agent-pages';
import { StepPrompt } from '@/features/chat/messages/turn/StepPrompt';
import { AskedMessage, StartedAt } from './SubagentTextBlocks';

interface Props {
  testId: string;
  source: string;
  /** Keeps whether the person unfolded it. */
  rowKey: string;
  startedAt?: number;
}

/** What the agent was asked: the message its tab starts with, or one line that unfolds on a phone's page. */
export function AgentBrief({ rowKey, startedAt, ...message }: Props) {
  if (useOnAgentPage())
    return message.source.trim() && <StepPrompt toolCallId={`page:${rowKey}`} asked={message.source} />;
  return (
    <>
      <StartedAt at={startedAt} />
      <AskedMessage {...message} />
    </>
  );
}
