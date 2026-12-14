import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CHAT_ID, makeController } from '@/features/chat/controller/__tests__/acp-test-kit';
import { useControllerState } from '@/features/chat/runtime/use-chat-thread-runtime';
import { useOwnSubagentCall } from '../use-own-subagent-call';

vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
}));

it('keeps the held call through a reset and reads it again at the boundary', async () => {
  const capabilities = { historyAround: true, historyAroundDescendants: true };
  const { ctrl, acpClient } = makeController(CHAT_ID, { capabilities });
  const call = {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'item',
    title: 'Agent',
    status: 'in_progress',
    rawInput: { description: 'Read the diff' },
    _meta: { '_mainframe.dev': { created: true, subagent: true, sourceToolCallId: 'call' } },
  };
  acpClient.historyAround = vi
    .fn()
    .mockResolvedValueOnce({ updates: [call], hasBefore: true, hasAfter: true })
    .mockResolvedValue({ stale: true, updates: [] });
  await ctrl.load();
  const view = renderHook(() =>
    useOwnSubagentCall({
      controller: ctrl,
      state: useControllerState(ctrl),
      toolCallId: 'call',
      enabled: true,
      taskKey: null,
      active: true,
    }),
  );
  const phase = async (value: 'started' | 'reset' | 'done') => {
    await act(async () => acpClient.emitCompaction(CHAT_ID, value));
  };
  await phase('started');
  expect(view.result.current.kind).toBe('call');
  await phase('reset');
  expect(view.result.current.kind).toBe('call');
  await phase('done');
  expect(view.result.current.kind).toBe('missing');
  ctrl.dispose();
});
