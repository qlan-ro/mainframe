import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CHAT_ID, compactionUpdate, makeController } from '@/features/chat/controller/__tests__/acp-test-kit';
import { useControllerState } from '@/features/chat/runtime/use-chat-thread-runtime';
import { useOwnSubagentCall } from '../use-own-subagent-call';

vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
}));

it('keeps the held call through a failed compaction and reads it again after a completed one', async () => {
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
  const compaction = async (id: string, status: string) => {
    await act(async () => acpClient.emitUpdate(CHAT_ID, compactionUpdate(id, status)));
  };
  await compaction('cmp_1', 'in_progress');
  expect(view.result.current.own.kind).toBe('call');
  await compaction('cmp_1', 'failed');
  expect(view.result.current.own.kind).toBe('call');
  await compaction('cmp_2', 'completed');
  expect(view.result.current.own.kind).toBe('missing');
  ctrl.dispose();
});
