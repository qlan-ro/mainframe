/** The tool calls of a transcript, as the session panel's activity reads them. */
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { isErrorResult, resolveResultText } from '@/features/chat/tools/shared';

export interface ToolRef {
  messageId: string;
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  result: unknown;
  isError: boolean;
  createdAt: number;
}

export const string = (value: unknown): string => (typeof value === 'string' ? value : '');
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

export function resultRecord(value: unknown): Record<string, unknown> {
  const { text } = resolveResultText(value);
  try {
    return record(JSON.parse(text));
  } catch {
    return record(value);
  }
}

/**
 * Tool refs per message. A settled message keeps its identity while the tail
 * streams, so a chunk re-scans only the message that moved, not the transcript.
 */
const toolsByMessage = new WeakMap<TranscriptMessage, readonly ToolRef[]>();

function messageTools(message: TranscriptMessage): readonly ToolRef[] {
  const cached = toolsByMessage.get(message);
  if (cached) return cached;
  const tools: ToolRef[] = [];
  for (const part of message.content) {
    if (part.type !== 'tool-call') continue;
    tools.push({
      messageId: message.id,
      toolCallId: part.toolCallId,
      toolName: part.toolName,
      args: record(part.args),
      result: part.result,
      isError: isErrorResult(part.result, part.isError),
      createdAt: message.createdAt?.getTime() ?? 0,
    });
  }
  toolsByMessage.set(message, tools);
  return tools;
}

export function transcriptTools(messages: readonly TranscriptMessage[]): ToolRef[] {
  return messages.flatMap((message) => (message.role === 'assistant' ? messageTools(message) : []));
}
