import { expect, it } from 'vitest';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { readAgentWork } from '@/features/chat/messages/turn/agent-work';
import { describeAgent, ownTasks, pendingCalls, sessionRuns } from '../agent-status';
import { caseInputs, expectAgreement, matrix } from './row-and-tab-cases';

it.each(matrix)('%j', (entry) => {
  const { session, pending, cancelled } = entry;
  const { result, tasks, live } = caseInputs(entry);
  const part: ToolPart = {
    type: 'tool-call',
    toolName: 'Task',
    toolCallId: 'call-1',
    args: {},
    status: { type: 'complete' },
    ...result,
    messages: [
      {
        role: 'assistant',
        id: 'step',
        status: { type: 'complete', reason: 'stop' },
        createdAt: new Date(0),
        metadata: { custom: {} },
        content: [{ type: 'tool-call', toolName: 'Bash', toolCallId: 't-1', args: {} }],
      },
    ],
  };
  const state = {
    ...createChatThreadState('chat'),
    runState: { type: session },
    interactions: {
      permissions: pending ? { r: { request: { toolUseId: 't-1' } } } : {},
      queued: {},
    },
  } as ReturnType<typeof createChatThreadState>;
  const partLive = session !== 'idle';
  const row = readAgentWork(part, pendingCalls(state), partLive, { runs: sessionRuns(state), tasks, live });
  const tab = describeAgent(
    { call: { part, messageId: 'm-1' }, state, tasks: ownTasks(tasks, part.toolCallId), partLive },
    live,
  );
  expectAgreement(row.status, tab.status?.status ?? null, cancelled);
});

it('covers every combination', () => {
  expect(matrix).toHaveLength(1152);
});
