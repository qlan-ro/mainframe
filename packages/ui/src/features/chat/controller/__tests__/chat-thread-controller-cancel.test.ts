// @vitest-environment jsdom
/** Stop: one `session/cancel` for every provider, and when the chat reads as idle. */
import { recordsOf } from '@/features/chat/outbox/outbox';
import { shownHeld } from '@/features/chat/outbox/held-rows';
import { heldRows, hold, resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { beforeEach, expect, it, vi } from 'vitest';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { NotSentError } from '@qlan-ro/mainframe-client-core';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
  cancelQueuedMessage: vi.fn(),
}));

import { cancelQueuedMessage, getChat } from '../../../../lib/api/chats';
import { isRunningFromState, isTurnOpen } from '../../runtime/chat-extras';
import { deferred } from './acp-plane-kit';
import { CHAT_ID, makeChat, makeController, makeMsg, type ControllerRig } from './acp-test-kit';

const ADAPTERS = ['claude', 'codex', 'mock'];
const runState = ({ ctrl }: ControllerRig) => ctrl.getState().runState;
/** What each later read of the chat says. */
const chatReads = (...reads: Array<Parameters<typeof makeChat>[0]>) => {
  for (const read of reads) vi.mocked(getChat).mockResolvedValueOnce(makeChat(read));
};
const ref = (messageId: string): QueuedMessageRef => ({
  messageId,
  chatId: CHAT_ID,
  uuid: `u-${messageId}`,
  content: `queued ${messageId}`,
  timestamp: '2026-11-24T10:00:01.000Z',
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getChat)
    .mockReset()
    .mockResolvedValue(null as never);
  localStorage.clear();
  resetOutbox();
});

/** A loaded chat with one message queued behind it, its turn running unless said otherwise. */
async function loaded(adapterId: string, running = true): Promise<ControllerRig> {
  chatReads({ adapterId });
  const rig = makeController();
  await rig.ctrl.load();
  if (running) rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  rig.acpClient.emitQueueState(CHAT_ID, [ref('m1')]);
  return rig;
}
/** Stop sent one cancel and left the queue to the daemon. */
const expectAcpOnly = ({ ctrl, acpClient }: ControllerRig) => {
  expect(acpClient.cancelCalls).toEqual([CHAT_ID]);
  expect(cancelQueuedMessage).not.toHaveBeenCalled();
  expect(heldRows(CHAT_ID)).toEqual([]);
  expect(Object.values(ctrl.getState().interactions.queued)).toEqual([ref('m1')]);
};

it.each(ADAPTERS)('stops an idle %s chat with one cancel too, and leaves it idle', async (adapterId) => {
  const rig = await loaded(adapterId, false);

  await rig.ctrl.cancel();

  expectAcpOnly(rig);
  expect(runState(rig)).toEqual({ type: 'idle' });
});

it.each(ADAPTERS)('stops a %s turn with one cancel however often it is pressed', async (adapterId) => {
  const rig = await loaded(adapterId);

  await Promise.all([rig.ctrl.cancel(), rig.ctrl.cancel()]);
  expect(runState(rig)).toEqual({ type: 'cancelling' });
  await rig.ctrl.cancel();
  expectAcpOnly(rig);

  rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled' });
  await vi.waitFor(() => expect(runState(rig)).toEqual({ type: 'idle' }));
});

it.each([
  { newerSend: false, expected: 'idle' },
  { newerSend: true, expected: 'running' },
])('reads as $expected when the daemon had nothing running (sent since: $newerSend)', async (c) => {
  const rig = await loaded('codex');
  const read = deferred<ReturnType<typeof makeChat>>();
  vi.mocked(getChat).mockReturnValueOnce(read.promise);

  const stop = rig.ctrl.cancel();
  await vi.waitFor(() => expect(getChat).toHaveBeenCalledTimes(2));
  if (c.newerSend) await rig.ctrl.sendMessage(makeMsg('new turn'));
  read.resolve(makeChat({ adapterId: 'codex', isRunning: false }));
  await stop;

  expect(runState(rig).type).toBe(c.expected);
});

it('keeps the turn running when its Stop cannot be written, and sends one at the next press', async () => {
  const rig = await loaded('claude');
  const cancel = rig.acpClient.cancel;
  rig.acpClient.cancel = () => {
    throw new NotSentError('connection closed');
  };

  await expect(rig.ctrl.cancel()).rejects.toThrow('connection closed');
  expect(runState(rig).type).toBe('running');
  rig.acpClient.cancel = cancel;
  await rig.ctrl.cancel();

  expectAcpOnly(rig);
});

it.each(['codex', 'claude'])(
  're-enables Stop for %s when the daemon restates the active turn after a failed Stop',
  async (adapter) => {
    const rig = await loaded(adapter);
    await rig.ctrl.cancel();
    expect(runState(rig).type).toBe('cancelling');

    const running = { sessionUpdate: 'state_update', state: 'running' } as const;
    const background = adapter === 'claude' ? [{ type: 'terminal' as const, terminalId: 't1' }] : undefined;
    if (background) {
      rig.acpClient.emitUpdate(CHAT_ID, { ...running, background });
      expect(runState(rig).type).toBe('cancelling');
    }
    const reason = 'The stop was not confirmed. The turn is still running.';
    rig.acpClient.emitUpdate(CHAT_ID, {
      sessionUpdate: 'notice',
      severity: 'warning',
      title: 'Stop failed',
      description: reason,
    });
    expect(runState(rig).type).toBe('cancelling');
    rig.acpClient.emitUpdate(CHAT_ID, { ...running, background });
    await vi.waitFor(() => expect(runState(rig).type).toBe('running'));
    await rig.ctrl.cancel();

    expect(rig.acpClient.cancelCalls).toEqual([CHAT_ID, CHAT_ID]);
    expect(runState(rig).type).toBe('cancelling');
  },
);

it.each([
  ['a Stop of the turn', (rig: ControllerRig) => rig.ctrl.cancel()],
  ['a Stop of sub-agents alone', async (rig: ControllerRig) => rig.ctrl.withholdSends()],
])('gives back the rows Send now has not sent on %s', async (_what, stop) => {
  hold(CHAT_ID, ref('m1'));
  hold(CHAT_ID, { ...ref('m2'), timestamp: '2026-11-24T10:00:02.000Z' });
  const before = heldRows(CHAT_ID);
  const rig = await loaded('claude', false);

  const press = rig.ctrl.sendHeld('m1', recordsOf(CHAT_ID).map(shownHeld));
  await stop(rig);
  await press;

  expect(rig.acpClient.promptCalls).toEqual([]);
  expect(heldRows(CHAT_ID)).toEqual(before);
});

const CHILD = `${CHAT_ID}/agent/a1`;
const gate = (sessionId: string) => ({
  sessionId,
  title: 'Run a command',
  options: [{ optionId: 'allow-once', name: 'Allow', kind: 'allow_once' as const }],
  _meta: {
    '_mainframe.dev': {
      controlRequest: { requestId: 'req-1', toolName: 'Bash', toolUseId: 'tool-c', input: {}, suggestions: [] },
    },
  },
});

/** A running turn with a sub-agent, then a question from `asks` while the daemon reports `state`. */
async function asked(asks: string, state: 'running' | 'requires_action') {
  const rig = await loaded('claude');
  rig.acpClient.emitUpdate(CHAT_ID, {
    sessionUpdate: 'subagent_update',
    sessionId: CHILD,
    state: { state: 'running' },
  });
  rig.acpClient.emitPermissionRequest('rpc-1', gate(asks));
  const background = [{ type: 'subagent' as const, sessionId: CHILD }];
  rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state, background });
  expect(Object.keys(rig.ctrl.getState().interactions.permissions)).toEqual(['req-1']);
  return rig;
}

it.each([
  ['runs on while a sub-agent asks you', CHILD, 'running', true],
  ['waits on its own question', CHAT_ID, 'requires_action', false],
] as const)('Stop ends a turn that %s', async (_name, asks, state, runs) => {
  const rig = await asked(asks, state);
  expect(isRunningFromState(rig.ctrl.getState())).toBe(runs);
  expect(isTurnOpen(rig.ctrl.getState())).toBe(true);

  await rig.ctrl.cancel();

  expect(rig.acpClient.cancelCalls).toEqual([CHAT_ID]);
  expect(runState(rig).type).toBe('cancelling');
});
