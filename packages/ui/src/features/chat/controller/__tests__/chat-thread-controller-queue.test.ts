// @vitest-environment jsdom
/**
 * The controller's queue actions: Remove says only what the daemon said, and the transcript re-pins
 * (`user-sent.ts`) for what the user sends, never for a prompt the daemon releases by itself. A steer
 * the daemon refuses joins the queue instead.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PROMPT_REFUSED, type QueuedMessageRef } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  cancelQueuedMessage: vi.fn(),
  resumeQueuedMessages: vi.fn().mockResolvedValue(undefined),
  sendHeldQueueNow: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { info: vi.fn(), warning: vi.fn() } }));

import { mfToast } from '@/lib/toast';
import { cancelQueuedMessage, resumeQueuedMessages, sendHeldQueueNow } from '../../../../lib/api/chats';
import { useHeldQueue } from '../../composer/queue/held-queue-store';
import { withSteer } from '../steer';
import { TranscriptProjector } from '../transcript-projector';
import { onUserSent } from '../user-sent';
import { CHAT_ID, PORT, flushMicrotasks, makeController, makeMsg, userMessageUpdate } from './acp-test-kit';

const queued: QueuedMessageRef = {
  messageId: 'q1',
  chatId: CHAT_ID,
  uuid: 'u-q1',
  content: 'queued while running',
  timestamp: '2026-11-24T10:00:01.000Z',
};

const heard = vi.fn();
let stopHearing: () => void;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  useHeldQueue.setState({ byChat: {} });
  stopHearing = onUserSent(CHAT_ID, heard);
});
afterEach(() => stopHearing());

it.each([
  ['cancelled', undefined, true, [], []],
  ['sent', undefined, false, ['This message was already sent'], []],
  ['not_found', undefined, false, ['This message is no longer in the queue'], []],
  ['not_found', 'unconfirmed', false, ['This message is no longer in the queue'], []],
  ['unknown', undefined, false, [], ['This message may already have been sent']],
] as const)(
  'Remove answered "%s" for a row the queue shows as %s',
  async (outcome, delivery, removed, info, warning) => {
    vi.mocked(cancelQueuedMessage).mockResolvedValue(outcome);
    const { ctrl, acpClient } = makeController();
    await ctrl.load();
    acpClient.emitQueueState(CHAT_ID, [{ ...queued, delivery }]);

    expect(await ctrl.cancelQueued('q1')).toBe(removed);

    expect(cancelQueuedMessage).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, 'q1');
    expect(vi.mocked(mfToast.info).mock.calls.map(([title]) => title)).toEqual(info);
    expect(vi.mocked(mfToast.warning).mock.calls.map(([title]) => title)).toEqual(warning);
  },
);

it('Send now on a held row re-pins once, as the row goes out, and not for a row already claimed', async () => {
  const { ctrl, acpClient } = makeController();
  useHeldQueue.getState().hold(CHAT_ID, queued);
  await ctrl.sendHeld('missing-row');
  expect(heard).not.toHaveBeenCalled();

  await ctrl.sendHeld('q1');
  expect(heard).toHaveBeenCalledOnce();
  expect(acpClient.promptCalls.map(({ text }) => text)).toEqual(['queued while running']);
  acpClient.promptCalls[0]!.insert('message:0:top:q1');
  await flushMicrotasks();
  await ctrl.sendHeld('q1');
  expect(heard).toHaveBeenCalledOnce();
});

it('Resume and Send now on a queue the daemon holds re-pin once the daemon took the request', async () => {
  const { ctrl } = makeController();
  vi.mocked(resumeQueuedMessages).mockRejectedValueOnce(new Error('offline'));
  await expect(ctrl.resumeQueue()).rejects.toThrow('offline');
  expect(heard).not.toHaveBeenCalled();

  await ctrl.resumeQueue();
  expect(resumeQueuedMessages).toHaveBeenLastCalledWith(PORT, CHAT_ID);
  expect(heard).toHaveBeenCalledTimes(1);

  await ctrl.sendQueueNow('m1');
  expect(sendHeldQueueNow).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, 'm1');
  expect(heard).toHaveBeenCalledTimes(2);
});

it('a queued prompt the daemon releases at turn end does not re-pin', async () => {
  const { ctrl, acpClient } = makeController();
  await ctrl.load();
  acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  acpClient.emitQueueState(CHAT_ID, [queued]);
  acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' });
  acpClient.emitQueueState(CHAT_ID, []);
  acpClient.emitUpdate(CHAT_ID, userMessageUpdate('q1', 'queued while running'));
  acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  await flushMicrotasks();

  expect(ctrl.getState().runState.type).toBe('running');
  expect(ctrl.getState().interactions.queued).toEqual({});
  expect(heard).not.toHaveBeenCalled();
});

it('a steered skill the daemon runs only in a turn of its own shows once, as its queue row', async () => {
  const { ctrl, acpClient } = makeController(CHAT_ID, { capabilities: { queuedPrompts: true } });
  const shown = () => new TranscriptProjector().projectMessages(ctrl.getState()).map(({ id }) => id);
  await ctrl.sendMessage(makeMsg('Start the review'));
  const [starter] = shown();

  await ctrl.sendMessage({ ...makeMsg('/review the diff'), runConfig: withSteer(undefined) });
  const reason = 'A command runs in a turn of its own, so it cannot join a running turn';
  acpClient.promptCalls[1]!.refuse({
    code: PROMPT_REFUSED,
    message: 'Prompt refused',
    data: { '_mainframe.dev': { reason, neverDelivered: true } },
  });
  await flushMicrotasks();
  acpClient.emitQueueState(CHAT_ID, [{ ...queued, content: '/review the diff' }]);

  const [, steered, held] = acpClient.promptCalls.map(({ request }) => request);
  expect(steered?._meta).toEqual({ '_mainframe.dev': { delivery: 'steer_only' } });
  expect(held).toEqual({
    sessionId: CHAT_ID,
    prompt: [{ type: 'text', text: '/review the diff' }],
    idempotencyKey: expect.not.stringMatching(steered!.idempotencyKey!),
  });
  expect(shown()).toEqual([starter]);
  expect(Object.values(ctrl.getState().interactions.queued).map(({ content }) => content)).toEqual([
    '/review the diff',
  ]);
});
