/** The line under a closed agent's row: what it found, why it failed, or what it does now. */
import { FadeName } from '@/features/chat/parts/FadeName';
import { rowName, toolRowFacts } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-row';
import { argText } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import { fileName } from '../../mentioned-files/mentioned-files';
import { isTouchTranscript } from '../../transcript-density';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { cn } from '@/lib/utils';
import { InlineReply } from './InlineReply';
import { useRowOpen } from './use-row-open';

/** A phone's line has no room for the folders of a file. */
function stepWords(part: ToolPart): string {
  const facts = toolRowFacts(part, 'running');
  const file = isTouchTranscript() && argText(part, 'file_path');
  return rowName(file ? { ...facts, target: fileName(file) } : facts);
}

/** What an agent did last, in the words of its own row: "Reading docs/quota.md", or its latest prose. */
export function latestStep(messages: readonly Pick<TranscriptMessage, 'role' | 'content'>[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index--) {
    const { role, content } = messages[index]!;
    if (role !== 'assistant') continue;
    for (let at = content.length - 1; at >= 0; at--) {
      const part = content[at]!;
      if (part.type === 'tool-call') return stepWords(part as ToolPart);
      if (part.type === 'text' && part.text.trim()) return part.text;
    }
  }
  return undefined;
}

export interface AgentPreviewProps {
  rowKey: string;
  /** Whether the row opens by itself, having failed last. */
  failed: boolean;
  status?: string;
  text?: string;
}

export function AgentPreview({ rowKey, failed, status, text }: AgentPreviewProps) {
  const { open } = useRowOpen(rowKey, failed);
  if (open || !text) return null;
  return (
    <FadeName
      data-testid="chat-agent-preview"
      className={cn(
        'pl-6 text-sm',
        status === 'failed' ? 'text-fail' : status === 'success' ? 'text-foreground' : 'text-muted-foreground',
      )}
    >
      <InlineReply text={text.slice(0, 300)} />
    </FadeName>
  );
}
