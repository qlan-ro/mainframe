/** The facade streams only a chat on screen; a draft has none until it adopts its daemon id. */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));

import { STAGED } from './acp-plane-kit';
import { getChat, resumeChat } from '../../../../lib/api/chats';
import {
  CHAT_ID,
  flushMicrotasks,
  makeChat,
  makeController,
  makeMsg,
  SESSION_CWD,
  type FakeAcpClient,
} from './acp-test-kit';

const DRAFT = '__LOCALID_abc';
const REMOTE = 'chat-real-1';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getChat).mockImplementation(async (_port, id) => makeChat({ id }));
});

const says = (client: FakeAcpClient, messageId: string) =>
  client.emitUpdate(CHAT_ID, {
    sessionUpdate: 'agent_message',
    messageId,
    content: [{ type: 'text', text: messageId }],
  });

it('stops streaming a chat that leaves the screen, and picks up where it was settled', async () => {
  const { ctrl, acpClient } = makeController();
  await ctrl.load();
  says(acpClient, 'm1');
  acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' });

  ctrl.setActive(false);
  expect(acpClient.detachCalls).toEqual([CHAT_ID]);
  says(acpClient, 'unheard');
  expect(ctrl.getState().messages.map(({ id }) => id)).toEqual(['m1']);

  ctrl.setActive(true);
  await flushMicrotasks();
  expect(acpClient.resumeCalls.map(({ cursor }) => cursor)).toEqual([
    { type: 'start' },
    { type: '_mainframe.dev/item', itemId: 'm1' },
  ]);
});

it.each(['started', 'reset'] as const)(
  'uses the resumed compaction phase %s while the turn keeps running',
  async (phase) => {
    const { ctrl, acpClient } = makeController(CHAT_ID, { capabilities: STAGED, holdReplay: true });
    const replay = async (progress: 'started' | 'reset') => {
      await flushMicrotasks();
      acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
      acpClient.emitCompaction(CHAT_ID, progress);
      acpClient.emitReplayComplete(CHAT_ID);
      await flushMicrotasks();
    };
    const loading = ctrl.load();
    await replay('started');
    await loading;
    expect(ctrl.getState().compacting).toBe(true);
    ctrl.setActive(false);
    acpClient.emitCompaction(CHAT_ID, 'done');
    ctrl.setActive(true);
    await replay(phase);
    expect(ctrl.getState()).toMatchObject({ compacting: phase === 'started', runState: { type: 'running' } });
  },
);

it('prompts from a chat that was never on screen once a state-only resume made it active', async () => {
  const { ctrl, acpClient } = makeController(CHAT_ID, { active: false });
  const order: string[] = [];
  const { resume } = acpClient;
  acpClient.resume = (args) => (order.push('resume'), resume(args));
  acpClient.prompts.start.mockImplementationOnce(async () => (order.push('prompt'), { messageId: 'm-1' }));
  await ctrl.load();
  await ctrl.sendMessage(makeMsg('hi'));

  expect(order).toEqual(['resume', 'prompt']);
  expect(acpClient.resumeCalls).toEqual([{ sessionId: CHAT_ID, cursor: undefined, cwd: SESSION_CWD }]);
  expect(acpClient.prompts.start).toHaveBeenCalledTimes(1);
});

it('streams while either the main thread or a workspace tab shows the chat', async () => {
  const { ctrl, acpClient } = makeController(CHAT_ID, { active: false });
  await ctrl.load();
  const streams = () => [acpClient.resumeCalls.length, acpClient.detachCalls.length];

  const release = ctrl.holdActive();
  await flushMicrotasks();
  expect(streams()).toEqual([1, 0]);
  ctrl.setActive(true);
  ctrl.setActive(false);
  await flushMicrotasks();
  expect(streams()).toEqual([1, 0]);
  expect(ctrl.isInUse()).toBe(true);
  release();
  expect(streams()).toEqual([1, 1]);
  expect(ctrl.isInUse()).toBe(false);

  // Released twice, a tab does not take the main thread's hold with it.
  ctrl.setActive(true);
  release();
  expect(ctrl.isInUse()).toBe(true);
  expect(acpClient.detachCalls).toHaveLength(1);
});

it('asks the daemon nothing about a draft, then loads it dormant under the id it adopts', async () => {
  const { ctrl, ws, acpClient } = makeController(DRAFT, { active: false });
  const subscribe = vi.spyOn(ws.fakeClient, 'subscribe');
  await ctrl.load();
  ctrl.subscribeLive()();
  expect(getChat).not.toHaveBeenCalled();
  expect(subscribe).not.toHaveBeenCalled();
  expect(resumeChat).not.toHaveBeenCalled();
  expect(ctrl.getState().loadState.type).toBe('idle');

  ctrl.setRemoteId(REMOTE);
  // At once: the composer and the file search read it.
  expect(ctrl.getState().chatId).toBe(REMOTE);
  await flushMicrotasks();
  expect(vi.mocked(getChat).mock.calls.map(([, id]) => id)).toEqual([REMOTE]);
  expect(ctrl.getState().loadState.type).toBe('ready');
  expect(acpClient.resumeCalls).toEqual([]);

  ctrl.subscribeLive();
  expect(subscribe.mock.calls).toEqual([[REMOTE]]);
  expect(() => ctrl.setRemoteId('chat-other')).toThrow();
  expect(() => ctrl.setRemoteId(REMOTE)).not.toThrow();
});

it('attaches an active draft when it adopts its id, through the handoff that deactivates it meanwhile', async () => {
  const { ctrl, acpClient } = makeController(DRAFT, { holdReplay: true });
  expect(acpClient.resumeCalls).toEqual([]);
  ctrl.setRemoteId(REMOTE);
  await flushMicrotasks();
  const start = { sessionId: REMOTE, cursor: { type: 'start' }, cwd: SESSION_CWD };
  expect(acpClient.resumeCalls).toEqual([start]);

  // The draft's view unmounts and the chat's mounts while the first replay is still open.
  ctrl.setActive(false);
  ctrl.setActive(true);
  await flushMicrotasks();
  expect(ctrl.getState().loadState.type).not.toBe('error');
  expect(acpClient.resumeCalls).toEqual([start, start]);

  acpClient.emitReplayComplete(REMOTE);
  acpClient.emitReplayComplete(REMOTE);
  await flushMicrotasks();
  expect(ctrl.getState().loadState.type).toBe('ready');
});

it('stays loaded when a gap overtakes the first replay', async () => {
  const { ctrl, acpClient } = makeController(CHAT_ID, { holdReplay: true });
  const loading = ctrl.load();
  await flushMicrotasks();

  acpClient.emitGap();
  await loading;

  expect(ctrl.getState().loadState.type).toBe('ready');
  expect(acpClient.resumeCalls).toHaveLength(2);
});
