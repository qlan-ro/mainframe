import { useOnAgentPage } from '@/features/chat/agent-pages';
import { StepPrompt } from '@/features/chat/messages/turn/StepPrompt';
import { ProseBlock } from './SubagentTextBlocks';

interface Props {
  label: string;
  testId: string;
  source: string;
  /** Keeps whether the person unfolded it. */
  rowKey: string;
}

/** What the agent was asked: in full in a tab, and one line that unfolds on a phone's page. */
export function AgentBrief({ rowKey, ...block }: Props) {
  if (!useOnAgentPage()) return <ProseBlock {...block} />;
  return block.source.trim() && <StepPrompt toolCallId={`page:${rowKey}`} asked={block.source} />;
}
