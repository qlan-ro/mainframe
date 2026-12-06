import { expect, it } from 'vitest';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { findSubagentCall } from '@qlan-ro/mainframe-client-core/transcript/view-model/find-subagent-call';
import { partStatusOf } from '@qlan-ro/mainframe-client-core/transcript/view-model/part-status';
import { readAgentWork } from '@/features/chat/messages/turn/agent-work';
import { describeAgent, ownTasks, pendingCalls, sessionRuns } from '../agent-status';
import { caseInputs, expectAgreement, matrix } from './row-and-tab-cases';

it.each(matrix)('%j', (entry) => {
  const { session, pending, cancelled } = entry;
  const { message, tasks, live } = caseInputs(entry);
  const call = findSubagentCall([message], 'call-1')!;
  const part = { ...call.part, status: partStatusOf(message, 0, call.part) };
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
  const tab = describeAgent({ call, state, tasks: ownTasks(tasks, part.toolCallId), partLive }, live);
  expectAgreement(row.status, tab.status?.status ?? null, cancelled);
});

it('covers every combination', () => {
  expect(matrix).toHaveLength(1152);
});
