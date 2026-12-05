import { expect, it } from 'vitest';
import { partStatusOf } from '@qlan-ro/mainframe-client-core/transcript/view-model/part-status';
import type {
  TranscriptAssistantMessage,
  TranscriptPart,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { partStatusOf as bridgePartStatusOf } from '../aui-bridge';

it('matches assistant-ui part status for streaming, settled and gated messages', () => {
  const tool = { type: 'tool-call', toolName: 'Read', toolCallId: 'call', args: {} } as const;
  const content: TranscriptPart[] = [
    { type: 'text', text: 'first', status: { type: 'complete' } },
    { type: 'text', text: 'streaming', status: { type: 'running' } },
    { type: 'reasoning', text: 'interrupted', status: { type: 'incomplete', reason: 'cancelled' } },
    tool,
    { ...tool, result: 'done' },
    { ...tool, result: 'partial', isPreliminary: true },
    { ...tool, result: 'pending', approval: {} },
    { ...tool, result: 'approved', approval: { approved: true } },
    { type: 'text', text: 'last' },
  ];
  const statuses: TranscriptAssistantMessage['status'][] = [
    { type: 'running' },
    { type: 'complete', reason: 'stop' },
    { type: 'incomplete', reason: 'error' },
    { type: 'requires-action', reason: 'tool-calls' },
  ];
  for (const status of statuses) {
    const message: TranscriptAssistantMessage = {
      id: 'reply',
      role: 'assistant',
      createdAt: new Date(0),
      content,
      metadata: { custom: {} },
      status,
    };
    for (const [index, part] of content.entries()) {
      expect(partStatusOf(message, index, part)).toEqual(bridgePartStatusOf(message, index, part));
    }
  }
});
