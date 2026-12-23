import type { AccumulatedItem } from '@qlan-ro/mainframe-client-core/transcript/view-model/accumulated-item';
import type { VoiceChatState } from '@qlan-ro/mainframe-client-core/voice/chat-target';

type Message = VoiceChatState['messages'][number];

/** One message per item is enough for voice, which reads prose and counts steps. */
export function voiceMessages(items: readonly AccumulatedItem[]): Message[] {
  return items.flatMap((item): Message[] => {
    if (item.kind === 'thought') return [];
    if (item.kind === 'tool-call') {
      const call = { type: 'tool-call' as const, toolCallId: item.id, toolName: item.name ?? 'tool', args: {} };
      return [{ id: item.id, role: 'assistant', content: [call] }];
    }
    const text = item.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    return [{ id: item.id, role: item.role === 'user' ? 'user' : 'assistant', content: [{ type: 'text', text }] }];
  });
}
