/** The line under a closed agent's row: what it found, why it failed, or what it does now. */
import { rowName, toolRowFacts } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-row';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { useRowOpen } from './use-row-open';

/** What an agent did last, in the words of its own row: "Reading docs/quota.md", or its latest prose. */
export function latestStep(messages: readonly Pick<TranscriptMessage, 'role' | 'content'>[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index--) {
    const { role, content } = messages[index]!;
    if (role !== 'assistant') continue;
    for (let at = content.length - 1; at >= 0; at--) {
      const part = content[at]!;
      if (part.type === 'tool-call') return rowName(toolRowFacts(part as ToolPart, 'running'));
      if (part.type === 'text' && part.text.trim()) return part.text;
    }
  }
  return undefined;
}

export function AgentPreview({ rowKey, failed, text }: { rowKey: string; failed: boolean; text?: string }) {
  const { open } = useRowOpen(rowKey, failed);
  if (open || !text) return null;
  return (
    <div data-testid="chat-agent-preview" className="truncate pl-6 text-meta text-muted-foreground">
      {text.slice(0, 300)}
    </div>
  );
}
