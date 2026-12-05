import { resumedAgentId } from './subagent-facts';
import type { TranscriptMessage } from './transcript-message';

const indexes = new WeakMap<readonly TranscriptMessage[], ReadonlySet<string>>();

export function resumeIndex(messages: readonly TranscriptMessage[]): ReadonlySet<string> {
  const cached = indexes.get(messages);
  if (cached) return cached;
  const ids = new Set<string>();
  for (const message of messages) {
    for (const entry of message.content) {
      if (entry.type !== 'tool-call' || (entry.toolName !== 'Task' && entry.toolName !== 'SendMessage')) continue;
      const id = resumedAgentId(entry.result);
      if (id) ids.add(id);
    }
  }
  indexes.set(messages, ids);
  return ids;
}
