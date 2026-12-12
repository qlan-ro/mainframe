import { expect, it } from 'vitest';
import { partStatusOf } from '@qlan-ro/mainframe-client-core/transcript/view-model/part-status';
import type {
  TranscriptAssistantMessage,
  TranscriptMessage,
  TranscriptPart,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { partStatusOf as bridgePartStatusOf } from '../aui-bridge';

it('reads every part’s status as assistant-ui does, whatever its message', () => {
  const tool = { type: 'tool-call', toolName: 'Read', toolCallId: 'call', args: {} } as const;
  const last = { type: 'text', text: 'last' } as const;
  const content: TranscriptPart[] = [
    { type: 'text', text: 'first', status: { type: 'complete' } },
    { type: 'text', text: 'streaming', status: { type: 'running' } },
    { type: 'reasoning', text: 'interrupted', status: { type: 'incomplete', reason: 'cancelled' } },
    { type: 'text', text: 'unknown reason', status: { type: 'incomplete', reason: 'constructor' as 'other' } },
    tool,
    { ...tool, result: 'interrupted', interrupt: {} } as TranscriptPart,
    { ...tool, result: 'done' },
    { ...tool, result: 'partial', isPreliminary: true },
    { ...tool, result: 'pending', approval: {} },
    { ...tool, result: 'approved', approval: { approved: true } },
    last,
  ];
  const statuses: TranscriptAssistantMessage['status'][] = [
    { type: 'running' },
    { type: 'complete', reason: 'stop' },
    { type: 'incomplete', reason: 'error' },
    { type: 'requires-action', reason: 'tool-calls' },
    { type: 'requires-action', reason: 'interrupt' },
  ];
  const base = { id: 'message', createdAt: new Date(0), metadata: { custom: {} } };
  const messages: TranscriptMessage[] = [
    ...statuses.map((status) => ({ ...base, role: 'assistant' as const, content, status })),
    { ...base, role: 'user', content: [last] },
    { ...base, role: 'system', content: [last] },
  ];
  for (const message of messages)
    for (const [index, part] of message.content.entries())
      expect(partStatusOf(message, index, part), `part ${index} of ${JSON.stringify(message)}`).toEqual(
        bridgePartStatusOf(message, index, part),
      );
  // Before any content arrives, the empty part a view draws stands at index zero.
  const empty: TranscriptMessage = { ...base, role: 'assistant', content: [], status: { type: 'running' } };
  expect(partStatusOf(empty, 0, last)).toEqual(bridgePartStatusOf(empty, 0, last));
});
