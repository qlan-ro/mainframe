// @vitest-environment jsdom
/** Stop: what it asks of each provider, what becomes of the queue, and when the chat reads as idle. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
  interruptChat: vi.fn().mockResolvedValue(undefined),
  interruptCodex: vi.fn(),
  cancelQueuedMessage: vi.fn(),
  editQueuedMessage: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));

import { mfToast } from '@/lib/toast';
import { cancelQueuedMessage, getChat, interruptChat, interruptCodex } from '../../../../lib/api/chats';
import { useHeldQueue } from '../../composer/queue/held-queue-store';
import { deferred } from './acp-plane-kit';
import { CHAT_ID, flushMicrotasks, makeChat, makeController, makeMsg, type ControllerRig } from './acp-test-kit';

const heldRows = () => useHeldQueue.getState().byChat[CHAT_ID] ?? [];
const runState = ({ ctrl }: ControllerRig) => ctrl.getState().runState;
/** What each later read of the chat says. */
const chatReads = (...reads: Array<Parameters<typeof makeChat>[0]>) => {
  for (const read of reads) vi.mocked(getChat).mockResolvedValueOnce(makeChat(read));
};
/** How the daemon answers a held prompt it gave up before inserting it. */
const withdrawn = (reason: string) => ({
  code: -32800,
  message: 'Request cancelled',
  data: { '_mainframe.dev': { withdrawn: reason } },
});
const ref = (messageId: string, second: number, content = `queued ${messageId}`): QueuedMessageRef => ({
  messageId,
  chatId: CHAT_ID,
  uuid: `u-${messageId}`,
  content,
  timestamp: `2026-11-24T10:00:0${second}.000Z`,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getChat)
    .mockReset()
    .mockResolvedValue(null as never);
  vi.mocked(interruptCodex).mockResolvedValue({ outcome: 'stopped' });
  vi.mocked(cancelQueuedMessage).mockResolvedValue('cancelled');
  localStorage.clear();
  useHeldQueue.setState({ byChat: {} });
});

/** A loaded chat with a turn running and one message queued behind it. */
async function running(adapterId: string): Promise<ControllerRig> {
  chatReads({ adapterId });
  const rig = makeController();
  await rig.ctrl.load();
  rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  rig.acpClient.emitQueueState(CHAT_ID, [ref('m1', 1)]);
  return rig;
}
const expectQueueKept = ({ ctrl }: ControllerRig) => {
  expect(cancelQueuedMessage).not.toHaveBeenCalled();
  expect(heldRows()).toEqual([]);
  expect(Object.values(ctrl.getState().interactions.queued)).toEqual([ref('m1', 1)]);
};

it.each([
  { adapterId: 'mock', asked: 0 },
  // Its daemon-side queue may be about to start the next turn.
  { adapterId: 'claude', asked: 1 },
])('leaves an idle $adapterId chat idle, with its queue', async ({ adapterId, asked }) => {
  chatReads({ adapterId });
  const rig = makeController();
  await rig.ctrl.load();
  rig.acpClient.emitQueueState(CHAT_ID, [ref('m1', 1)]);

  await rig.ctrl.cancel();

  expect(runState(rig)).toEqual({ type: 'idle' });
  expect(interruptChat).toHaveBeenCalledTimes(asked);
  expect(rig.acpClient.cancelCalls).toEqual([]);
  expect(mfToast.info).not.toHaveBeenCalled();
  expectQueueKept(rig);
});

it('stops a Claude turn over ACP, keeps its queue, and settles once the daemon reads idle', async () => {
  const rig = await running('claude');
  chatReads({ isRunning: true }, { isRunning: false });

  await rig.ctrl.cancel();
  expect(runState(rig)).toEqual({ type: 'cancelling' });
  expect(rig.acpClient.cancelCalls).toEqual([CHAT_ID]);
  expect(interruptChat).not.toHaveBeenCalled();

  // A second press goes through HTTP.
  await rig.ctrl.cancel();
  expect(interruptChat).toHaveBeenCalledOnce();
  expect(runState(rig)).toEqual({ type: 'idle' });
  expectQueueKept(rig);
});

it('settles a Claude Stop at once when the daemon is idle already', async () => {
  const rig = await running('claude');
  chatReads({ isRunning: false });

  await rig.ctrl.cancel();

  expect(runState(rig)).toEqual({ type: 'idle' });
});

it('stops a Codex turn over HTTP, once however often it is pressed, and keeps its queue', async () => {
  const rig = await running('codex');

  await Promise.all([rig.ctrl.cancel(), rig.ctrl.cancel()]);

  expect(interruptCodex).toHaveBeenCalledOnce();
  expect(rig.acpClient.cancelCalls).toEqual([]);
  expectQueueKept(rig);
});

it('keeps a Codex turn running when its Stop fails, and settles it quietly when there is nothing to stop', async () => {
  const rig = await running('codex');
  vi.mocked(interruptCodex)
    .mockRejectedValueOnce(new Error('Could not stop the chat.'))
    .mockResolvedValue({ outcome: 'nothingToStop' });

  await expect(rig.ctrl.cancel()).rejects.toThrow('Could not stop the chat.');
  expect(runState(rig).type).toBe('running');

  await rig.ctrl.cancel();
  await rig.ctrl.cancel();
  expect(runState(rig)).toEqual({ type: 'idle' });
  expect(mfToast.info).not.toHaveBeenCalled();
});

it.each([
  { newerSend: false, expected: 'idle' },
  { newerSend: true, expected: 'running' },
])('reads as $expected when a Codex Stop found nothing (sent since: $newerSend)', async ({ newerSend, expected }) => {
  chatReads({ adapterId: 'codex' });
  const response = deferred<Awaited<ReturnType<typeof interruptCodex>>>();
  vi.mocked(interruptCodex).mockReturnValueOnce(response.promise);
  const rig = makeController(CHAT_ID, { active: false });
  await rig.ctrl.load();
  rig.ctrl.subscribeLive();
  const snapshot = { type: 'chat.updated' as const, chat: makeChat({ adapterId: 'codex', isRunning: true }) };
  rig.ws.pushEvent(snapshot);

  const stop = rig.ctrl.cancel();
  if (newerSend) await rig.ctrl.sendMessage(makeMsg('new turn'));
  rig.ws.pushEvent(snapshot);
  response.resolve({ outcome: 'nothingToStop' });
  await stop;

  expect(runState(rig).type).toBe(expected);
});

it('asks the daemon before settling a Codex Stop when a replay told it more about the turn meanwhile', async () => {
  chatReads({ adapterId: 'codex' }, { adapterId: 'codex', isRunning: false });
  const response = deferred<Awaited<ReturnType<typeof interruptCodex>>>();
  vi.mocked(interruptCodex).mockReturnValueOnce(response.promise);
  const rig = makeController(CHAT_ID, { active: false, capabilities: { replayComplete: true } });
  await rig.ctrl.load();
  rig.ctrl.subscribeLive();
  rig.ws.pushEvent({ type: 'chat.updated', chat: makeChat({ adapterId: 'codex', isRunning: true }) });
  const stop = rig.ctrl.cancel();
  rig.ctrl.setActive(true);
  await flushMicrotasks();
  rig.acpClient.emitUpdate(CHAT_ID, {
    sessionUpdate: 'state_update',
    state: 'running',
    _meta: { '_mainframe.dev': { startedAtMs: 42 } },
  });
  rig.acpClient.emitReplayComplete(CHAT_ID);
  await flushMicrotasks();
  expect(runState(rig)).toMatchObject({ type: 'running', startedAtMs: 42 });

  response.resolve({ outcome: 'nothingToStop' });
  await stop;

  expect(getChat).toHaveBeenCalledTimes(2);
  expect(runState(rig).type).toBe('idle');
});

it('takes the queue back from any other provider before interrupting it', async () => {
  const rig = await running('mock');
  rig.acpClient.emitQueueState(CHAT_ID, [ref('m1', 1), ref('m2', 2)]);
  const order: string[] = [];
  vi.mocked(cancelQueuedMessage).mockImplementation(async (_port, _chat, id) => {
    order.push(id);
    return 'cancelled';
  });
  rig.acpClient.cancel = () => void order.push('interrupt');

  await rig.ctrl.cancel();

  expect(order).toEqual(['m1', 'm2', 'interrupt']);
  expect(heldRows()).toMatchObject([
    { messageId: 'm1', projectId: 'p1' },
    { messageId: 'm2', projectId: 'p1' },
  ]);
  expect(runState(rig)).toEqual({ type: 'cancelling' });
});

it('gives back the rows Send now has not sent, even with no turn showing yet', async () => {
  const store = useHeldQueue.getState();
  store.hold(CHAT_ID, ref('m1', 1));
  store.hold(CHAT_ID, ref('m2', 2));
  store.claimFrom(CHAT_ID, 'm1', 'p1');
  store.startSending(CHAT_ID, 'm1', 'p1');

  await makeController().ctrl.cancel();

  expect(heldRows()).toMatchObject([{ messageId: 'm1', claim: { started: true } }, { messageId: 'm2' }]);
  expect(heldRows()[1]).not.toHaveProperty('claim');
});

it('takes back held rows sent again with their edits, once each, when another provider stops', async () => {
  useHeldQueue.getState().hold(CHAT_ID, ref('b', 1, 'B'));
  useHeldQueue.getState().hold(CHAT_ID, ref('c', 2, 'C'));
  const { ctrl, acpClient } = await running('mock');

  await ctrl.sendHeld('b');
  expect(acpClient.promptCalls.map(({ text }) => text)).toEqual(['B', 'C']);
  expect(heldRows()).toEqual([]);
  acpClient.emitQueueState(CHAT_ID, [ref('qb', 8, 'B'), ref('qc', 9, 'C')]);
  await ctrl.editQueued('qb', 'B, reworded');
  acpClient.emitQueueState(CHAT_ID, [ref('qb', 8, 'B, reworded'), ref('qc', 9, 'C')]);
  await ctrl.cancel();
  for (const call of acpClient.promptCalls) call.refuse(withdrawn('removed'));
  await flushMicrotasks();

  expect(heldRows().map((row) => row.content)).toEqual(['B, reworded', 'C']);
});

it('gives back, where it stood, what this window queued and a Claude Stop withdrew', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-24T10:00:05.000Z'));
  const rig = await running('claude');
  await rig.ctrl.sendMessage(makeMsg('after this'));
  vi.setSystemTime(new Date('2026-11-24T10:00:09.000Z'));
  chatReads({ isRunning: false });

  await rig.ctrl.cancel();
  expect(rig.acpClient.cancelCalls).toEqual([CHAT_ID]);
  rig.acpClient.promptCalls[0]!.refuse(withdrawn('session_cancel'));
  await flushMicrotasks();
  vi.useRealTimers();

  expect(heldRows()).toMatchObject([{ content: 'after this', timestamp: '2026-11-24T10:00:05.000Z' }]);
  expect(rig.ctrl.getState().pendingUserMessages).toEqual({});
  expect(cancelQueuedMessage).not.toHaveBeenCalled();
});
