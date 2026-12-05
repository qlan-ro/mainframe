import { expect, it } from 'vitest';
import { resumeIndex } from '@qlan-ro/mainframe-client-core/transcript/view-model/subagent-resume-index';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';

it('shares the resume index for every row until the message list changes', () => {
  const messages: readonly TranscriptMessage[] = [
    {
      id: 'turn',
      role: 'assistant',
      status: { type: 'complete', reason: 'stop' },
      createdAt: new Date(0),
      metadata: { custom: {} },
      content: [
        {
          type: 'tool-call',
          toolCallId: 'resume',
          args: {},
          toolName: 'SendMessage',
          result: '{"success":true,"resumedAgentId":"worker"}',
        },
        {
          type: 'tool-call',
          toolCallId: 'read',
          args: {},
          toolName: 'Read',
          result: '{"success":true,"resumedAgentId":"unrelated"}',
        },
      ],
    },
  ];
  const index = resumeIndex(messages);
  expect([...index]).toEqual(['worker']);
  expect(resumeIndex(messages)).toBe(index);
  expect(resumeIndex([...messages])).not.toBe(index);
});
