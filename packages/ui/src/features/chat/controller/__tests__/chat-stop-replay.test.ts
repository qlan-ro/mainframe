// @vitest-environment jsdom
import { it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
  interruptChat: vi.fn().mockResolvedValue(undefined),
  interruptCodex: vi.fn().mockResolvedValue({ outcome: 'stopped' }),
  cancelQueuedMessage: vi.fn().mockResolvedValue('cancelled'),
  editQueuedMessage: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../../lib/api/git', () => ({
  acceptWorktreeOffer: vi.fn().mockResolvedValue(undefined),
  dismissWorktreeOffer: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({
  mfToast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn(), permission: vi.fn() },
}));

import { interruptCodex, getChat, interruptChat } from '../../../../lib/api/chats';
import { CHAT_ID, flushMicrotasks, makeChat, makeController, makeMsg } from './acp-test-kit';
import { deferred } from './acp-attachment-support';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getChat).mockReset();
});

it('keeps an optimistic send made after staged replay reports idle', async () => {
  const { ctrl, acpClient } = makeController(CHAT_ID, { capabilities: { replayComplete: true } });
  vi.useFakeTimers();
  try {
    const load = ctrl.load();
    await flushMicrotasks();
    acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' });
    const sending = ctrl.sendMessage(makeMsg('new turn'));
    acpClient.emitReplayComplete(CHAT_ID);
    await load;
    await sending;
    await vi.advanceTimersByTimeAsync(51);
    expect(ctrl.getState().runState.type).toBe('running');
  } finally {
    ctrl.dispose();
    vi.useRealTimers();
  }
});

it('confirms idle when replay adds the existing Codex turn timestamp during Stop', async () => {
  vi.mocked(getChat)
    .mockResolvedValueOnce(makeChat({ adapterId: 'codex' }))
    .mockResolvedValueOnce(makeChat({ adapterId: 'codex', isRunning: false }));
  const response = deferred<Awaited<ReturnType<typeof interruptCodex>>>();
  vi.mocked(interruptCodex).mockReturnValueOnce(response.promise);
  const { ctrl, ws, acpClient } = makeController(CHAT_ID, { active: false, capabilities: { replayComplete: true } });
  await ctrl.load();
  ctrl.subscribeLive();
  ws.pushEvent({ type: 'chat.updated', chat: makeChat({ adapterId: 'codex', isRunning: true }) });
  const stop = ctrl.cancel();
  ctrl.setActive(true);
  await flushMicrotasks();
  acpClient.emitUpdate(CHAT_ID, {
    sessionUpdate: 'state_update',
    state: 'running',
    _meta: { '_mainframe.dev': { startedAtMs: 42 } },
  });
  acpClient.emitReplayComplete(CHAT_ID);
  await flushMicrotasks();
  expect(ctrl.getState().runState).toMatchObject({ type: 'running', startedAtMs: 42 });
  response.resolve({ outcome: 'nothingToStop' });
  await stop;
  expect(ctrl.getState().runState.type).toBe('idle');
  ctrl.dispose();
});

it('reconciles a second Claude Stop through HTTP after the first read still sees running', async () => {
  vi.mocked(getChat)
    .mockResolvedValueOnce(makeChat())
    .mockResolvedValueOnce(makeChat({ isRunning: true }))
    .mockResolvedValueOnce(makeChat({ isRunning: false }));
  const { ctrl, acpClient } = makeController();
  await ctrl.load();
  acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  await ctrl.cancel();
  expect(ctrl.getState().runState.type).toBe('cancelling');
  await ctrl.cancel();
  expect(interruptChat).toHaveBeenCalledOnce();
  expect(ctrl.getState().runState.type).toBe('idle');
  ctrl.dispose();
});
