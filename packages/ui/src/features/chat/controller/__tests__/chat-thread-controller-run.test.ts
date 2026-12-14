/** Whether the chat reads as running, and where its run began (`run-start.ts`), from every source that says so. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StopReason } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

import { mfToast } from '@/lib/toast';
import { deferred, STAGED } from './acp-plane-kit';
import {
  CHAT_ID,
  compactionUpdate,
  flushMicrotasks,
  makeChat,
  makeController,
  makeMsg,
  userMessageUpdate,
} from './acp-test-kit';

const SETTLE_MS = 50;
const CREATED = { _meta: { '_mainframe.dev': { created: true } } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

function controller(options?: Parameters<typeof makeController>[1]) {
  const rig = makeController(CHAT_ID, options);
  const { ctrl, ws, acpClient } = rig;
  return {
    ...rig,
    running: (startedAtMs = 7) =>
      acpClient.emitUpdate(CHAT_ID, {
        sessionUpdate: 'state_update',
        state: 'running',
        _meta: { '_mainframe.dev': { startedAtMs } },
      }),
    idle: (stopReason?: StopReason) =>
      acpClient.emitUpdate(CHAT_ID, {
        sessionUpdate: 'state_update',
        state: 'idle',
        ...(stopReason && { stopReason }),
      }),
    says: (messageId: string) =>
      acpClient.emitUpdate(CHAT_ID, {
        sessionUpdate: 'agent_message',
        messageId,
        content: [{ type: 'text', text: messageId }],
        ...CREATED,
      }),
    asked: (messageId: string) => acpClient.emitUpdate(CHAT_ID, { ...userMessageUpdate(messageId, 'Go'), ...CREATED }),
    sideBand: (isRunning: boolean) => ws.pushEvent({ type: 'chat.updated', chat: makeChat({ isRunning }) }),
    state: () => ctrl.getState().runState.type,
    run: () => ctrl.getState().run,
  };
}
type Rig = ReturnType<typeof controller>;

async function loaded(): Promise<Rig> {
  const rig = controller();
  await rig.ctrl.load();
  rig.ctrl.subscribeLive();
  return rig;
}

it.each(['end_turn', 'cancelled', '_mainframe.dev/error', undefined] as const)(
  'reads as idle 50ms after a turn ends, its last content in, and forgets the run (%s)',
  async (reason) => {
    const rig = await loaded();
    rig.says('before');
    rig.running();
    rig.says('a1');
    expect(rig.run()).toEqual({ after: 'before', confirmed: true });

    rig.idle(reason);
    await vi.advanceTimersByTimeAsync(SETTLE_MS - 1);
    expect(rig.state()).toBe('running');
    await vi.advanceTimersByTimeAsync(1);
    expect(rig.ctrl.getState().runState).toEqual({ type: 'idle' });
    expect(rig.run()).toBeNull();
    expect(JSON.stringify({ ...rig.ctrl.getState(), messages: [] })).not.toContain('stopReason');
  },
);

const BOOM = [['Agent run failed', { description: 'boom' }]];
it.each<[string, (rig: Rig) => unknown, { state: string; run: unknown; toasts?: unknown[][] }]>([
  [
    'a queued prompt starting its turn',
    (rig) => rig.running(9),
    { state: 'running', run: { after: 'a1', confirmed: true } },
  ],
  ['a send', (rig) => rig.ctrl.sendMessage(makeMsg('go again')), { state: 'running', run: expect.anything() }],
  ['a late side-band snapshot of the ended turn', (rig) => rig.sideBand(true), { state: 'idle', run: null }],
  [
    'a failure',
    (rig) => rig.ws.pushEvent({ type: 'error', chatId: CHAT_ID, error: 'boom' }),
    { state: 'error', run: null, toasts: BOOM },
  ],
  [
    'another chat’s failure',
    (rig) => rig.ws.pushEvent({ type: 'error', chatId: 'other-chat', error: 'boom' }),
    { state: 'idle', run: null },
  ],
  ['the controller’s end', (rig) => rig.ctrl.dispose(), { state: 'running', run: { after: null, confirmed: true } }],
])('settles right when the 50ms see %s', async (_name, meanwhile, { state, run, toasts = [] }) => {
  const rig = await loaded();
  rig.running();
  rig.says('a1');
  rig.acpClient.emitUpdate(CHAT_ID, compactionUpdate('cmp_1', 'in_progress'));
  rig.acpClient.emitUpdate(CHAT_ID, compactionUpdate('cmp_1', 'failed'));
  rig.idle('end_turn');

  await meanwhile(rig);
  await vi.advanceTimersByTimeAsync(SETTLE_MS);

  expect(rig.state()).toBe(state);
  expect(rig.ctrl.getState().compacting).toBe(false);
  expect(rig.run()).toEqual(run);
  expect(vi.mocked(mfToast.error).mock.calls).toEqual(toasts);
});

it('keeps a send made while a replay was reporting the turn before it idle', async () => {
  const rig = controller({ holdReplay: true });
  const loading = rig.ctrl.load();
  await flushMicrotasks();
  rig.idle('end_turn');
  const sending = rig.ctrl.sendMessage(makeMsg('new turn'));
  rig.acpClient.emitReplayComplete(CHAT_ID);
  await loading;
  await sending;

  await vi.advanceTimersByTimeAsync(SETTLE_MS);

  expect(rig.state()).toBe('running');
});

it('believes the side-band while the facade is away, and the facade again once it is back', async () => {
  const rig = await loaded();
  rig.acpClient.connected = false;
  rig.sideBand(true);
  expect(rig.state()).toBe('running');

  const resume = deferred<Awaited<ReturnType<typeof rig.acpClient.resume>>>();
  vi.spyOn(rig.acpClient, 'resume').mockReturnValueOnce(resume.promise);
  rig.acpClient.connected = true;
  rig.acpClient.emitReconnect();
  rig.sideBand(false);
  expect(rig.state()).toBe('idle');
  rig.running();
  rig.sideBand(false);
  expect(rig.state()).toBe('idle');

  resume.resolve({});
  await vi.advanceTimersByTimeAsync(0);
  rig.sideBand(false);
  expect(rig.state()).toBe('running');
});

it('begins a run at the send, and none at a steer', async () => {
  const rig = await loaded();
  rig.says('before');
  await rig.ctrl.sendMessage(makeMsg('Go'));
  expect(rig.run()).toEqual({ after: 'before', confirmed: false });
  rig.running();
  rig.asked('u1');
  rig.says('a1');
  const begun = rig.run();
  expect(begun).toEqual({ after: 'before', confirmed: true });

  await rig.ctrl.sendMessage(makeMsg('More'));
  rig.asked('u2');
  rig.running();

  expect(rig.run()).toBe(begun);
});

it('fails the run a send began, but not the one a failed steer was meant for', async () => {
  const rig = await loaded();
  rig.running();
  rig.says('a1');
  const refused = async () => {
    await rig.ctrl.sendMessage(makeMsg('More'));
    const { promptCalls } = rig.acpClient;
    promptCalls[promptCalls.length - 1]!.refuse({ code: -32603, message: 'offline' });
    await flushMicrotasks();
  };

  await refused();
  expect(rig.state()).toBe('running');
  expect(rig.run()).toEqual({ after: null, confirmed: true });

  rig.idle('end_turn');
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  await refused();
  expect(rig.state()).toBe('error');
  expect(rig.run()).toBeNull();
});

it('does not guess where a run began that a load or a reconnect found under way', async () => {
  const rig = controller({ capabilities: STAGED, holdReplay: true });
  const loading = rig.ctrl.load();
  await flushMicrotasks();
  rig.asked('u1');
  rig.says('a1');
  rig.running();
  rig.acpClient.emitReplayComplete(CHAT_ID);
  await loading;
  expect(rig.run()).toEqual({ confirmed: true });

  rig.idle();
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  expect(rig.run()).toBeNull();
  rig.acpClient.emitGap();
  await flushMicrotasks();
  rig.says('a2');
  rig.running();
  rig.acpClient.emitReplayComplete(CHAT_ID);
  await flushMicrotasks();
  expect(rig.acpClient.resumeCalls[1]!.cursor).toEqual({ type: '_mainframe.dev/item', itemId: 'a1' });
  expect(rig.run()).toEqual({ confirmed: true });
});
