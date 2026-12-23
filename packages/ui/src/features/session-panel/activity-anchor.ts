/** Finds the messages that activity in the session panel belongs to. */
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { ActivityEntry } from './activity-model';

function containsToolCall(messages: readonly TranscriptMessage[] | undefined, ids: ReadonlySet<string>): boolean {
  return (messages ?? []).some((message) =>
    message.content.some(
      (part) => part.type === 'tool-call' && (ids.has(part.toolCallId) || containsToolCall(part.messages, ids)),
    ),
  );
}

/** The tool calls that started an agent now waiting on one of these requests. */
export function agentsAwaiting(
  messages: readonly TranscriptMessage[],
  pendingToolIds: ReadonlySet<string>,
): ReadonlySet<string> {
  const awaiting = new Set<string>();
  if (pendingToolIds.size === 0) return awaiting;
  for (const message of messages)
    for (const part of message.content)
      if (part.type === 'tool-call' && containsToolCall(part.messages, pendingToolIds)) awaiting.add(part.toolCallId);
  return awaiting;
}

/** A message as the thread or the controller holds it; only what the search reads. */
interface MessageNode {
  readonly id?: string;
  readonly content:
    | string
    | readonly {
        readonly type: string;
        readonly toolCallId?: string;
        readonly messages?: readonly MessageNode[];
      }[];
}

function holdsCall(message: MessageNode, toolCallId: string): string | undefined {
  if (typeof message.content === 'string') return undefined;
  return message.content.find(
    (part) =>
      part.type === 'tool-call' &&
      (part.toolCallId === toolCallId || part.messages?.some((child) => holdsCall(child, toolCallId) !== undefined)),
  )?.toolCallId;
}

/** Where a loaded tool call shows: its message, and the call whose row stands for it (its sub-agent's, when nested). */
export function findToolCall(
  messages: readonly MessageNode[],
  toolCallId: string,
): { messageId: string; toolCallId: string } | undefined {
  for (const message of messages) {
    const row = holdsCall(message, toolCallId);
    if (row && message.id) return { messageId: message.id, toolCallId: row };
  }
  return undefined;
}

/**
 * Work that names no call goes to the message nearest its start, as long as
 * that is in the loaded history (`hasMore`: there is an older part that isn't).
 */
export function anchorEntries(
  entries: ActivityEntry[],
  messages: readonly TranscriptMessage[],
  hasMore = false,
): ActivityEntry[] {
  const assistants = messages.filter((message) => message.role === 'assistant');
  const candidates = assistants.length ? assistants : messages;
  return entries.map((entry) => {
    if (entry.source || !entry.task || candidates.length === 0) return entry;
    const prior = candidates.filter((message) => (message.createdAt?.getTime() ?? Infinity) <= entry.startedAt);
    const nearest = prior[prior.length - 1] ?? (hasMore ? undefined : candidates[0]);
    return nearest ? { ...entry, source: { messageId: nearest.id, approximate: true } } : entry;
  });
}
