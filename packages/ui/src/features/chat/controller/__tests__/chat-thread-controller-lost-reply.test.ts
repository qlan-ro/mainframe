import { describeSendError } from '../describe-send-error';
/** A written send whose reply a dropped connection lost: never sent again by itself; Retry sends the same prompt. */
import { beforeEach, expect, it, vi } from 'vitest';
import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import { PROMPT_REFUSED } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
  unarchiveNativeSession: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));

import { uploadAttachments } from '../../../../lib/api/attachments';
import { getChat } from '../../../../lib/api/chats';
import { projectChatThreadMessages } from '../project-messages';
import {
  CHAT_ID,
  flushMicrotasks,
  makeChat,
  makeCompleteAttachment,
  makeController,
  makeMsg,
  userMessageUpdate,
} from './acp-test-kit';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(uploadAttachments).mockResolvedValue(['att-1']);
  vi.mocked(getChat).mockResolvedValue(null as never);
});

/** Sends each text, drops the connection under all of them, and brings the session back. */
async function afterLostReplies(...texts: string[]) {
  const rig = makeController();
  for (const text of texts) await rig.ctrl.sendMessage(makeMsg(text, [makeCompleteAttachment('plan.png')]));
  for (const call of rig.acpClient.promptCalls) call.refuse(new PromptConnectionLost());
  await flushMicrotasks();
  // Offline meanwhile, another device stopped or removed them: the daemon left their keys unused.
  rig.acpClient.emitReconnect();
  rig.acpClient.emitReplayComplete(CHAT_ID);
  await flushMicrotasks();
  const pending = () => Object.values(rig.ctrl.getState().pendingUserMessages);
  const requests = () => rig.acpClient.promptCalls.map(({ request }) => request);
  return { ...rig, pending, requests };
}

it('sends nothing by itself once the session is back, and says the message may be in already', async () => {
  const { ctrl, requests, pending } = await afterLostReplies('ship it');

  expect(requests()).toHaveLength(1);
  expect(projectChatThreadMessages(ctrl.getState())).toHaveLength(0);
  expect(pending()[0]).toMatchObject({ status: 'failed', deliveryUnknown: true });
  expect(describeSendError(pending()[0]!.error, { attachmentsRestored: false })).toContain(
    'may be in the conversation already',
  );
});

it('retries it as the same prompt under the same key, with the files it uploaded before', async () => {
  const { ctrl, pending, requests } = await afterLostReplies('ship it');

  await ctrl.retryMessage(pending()[0]!.clientId);

  const [lost, retried] = requests();
  expect(retried).toEqual(lost);
  expect(lost?._meta).toEqual({ '_mainframe.dev': { attachmentIds: ['att-1'] } });
  expect(uploadAttachments).toHaveBeenCalledOnce();
  expect(pending()[0]).toMatchObject({ status: 'pending', deliveryUnknown: true });
});

it('retries only the one asked for of two identical messages, under its own key', async () => {
  vi.mocked(uploadAttachments).mockResolvedValueOnce(['att-1']).mockResolvedValueOnce(['att-2']);
  const { ctrl, pending, requests } = await afterLostReplies('again', 'again');

  await ctrl.retryMessage(pending()[1]!.clientId);

  const [first, second, retried] = requests();
  expect(retried).toEqual(second);
  expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
  expect(pending().map(({ status }) => status)).toEqual(['failed', 'pending']);
});

const BACKGROUND_GATE = { isRunning: false, displayStatus: 'waiting' } as const;

it.each([
  { name: 'settles once the daemon runs nothing', read: { isRunning: false }, newer: false, run: 'idle', left: [] },
  {
    name: 'settles when only a background task waits for permission',
    read: { ...BACKGROUND_GATE, processState: 'idle' },
    newer: false,
    run: 'idle',
    left: [],
  },
  {
    name: 'settles when no process runs and a background task waits',
    read: { ...BACKGROUND_GATE, processState: null },
    newer: false,
    run: 'idle',
    left: [],
  },
  {
    name: 'keeps running while the daemon runs a turn',
    read: { isRunning: true, displayStatus: 'working', processState: 'working' },
    newer: false,
    run: 'running',
    left: [],
  },
  {
    name: 'keeps running while the turn waits for permission beside a background gate',
    read: { ...BACKGROUND_GATE, processState: 'working' },
    newer: false,
    run: 'running',
    left: [],
  },
  { name: 'keeps running when the chat cannot be read', read: 'unreadable', newer: false, run: 'running', left: [] },
  { name: 'keeps a newer send running', read: { isRunning: false }, newer: true, run: 'running', left: ['next'] },
] as const)('a Retry the daemon answers with the message already in, and no turn, $name', async (c) => {
  const { ctrl, acpClient, pending } = await afterLostReplies('ship it');
  // The first attempt was inserted, and its turn ended while the reply was lost: the catch-up shows it.
  acpClient.emitUpdate(CHAT_ID, userMessageUpdate('m-1', 'ship it'));
  if (c.read === 'unreadable') vi.mocked(getChat).mockRejectedValue(new Error('daemon unreachable'));
  else vi.mocked(getChat).mockResolvedValue(makeChat(c.read));

  await ctrl.retryMessage(pending()[0]!.clientId);
  if (c.newer) await ctrl.sendMessage(makeMsg('next'));
  acpClient.promptCalls[1]!.insert('m-1');
  await vi.waitFor(() => expect(pending().map(({ text }) => text)).toEqual(c.left));
  await flushMicrotasks();

  expect(ctrl.getState().runState.type).toBe(c.run);
});

it('settles a Retry sent while the reconnect’s idle is still settling, when the socket dropped the turn’s own idle', async () => {
  const rig = makeController();
  await rig.ctrl.sendMessage(makeMsg('ship it'));
  // The turn ran and ended, but its idle went down with the socket.
  rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  rig.acpClient.emitUpdate(CHAT_ID, userMessageUpdate('m-1', 'ship it'));
  rig.acpClient.promptCalls[0]!.refuse(new PromptConnectionLost());
  await flushMicrotasks();
  // The catch-up shows the message in and the session idle.
  rig.acpClient.emitReconnect();
  await flushMicrotasks();
  rig.acpClient.emitUpdate(CHAT_ID, userMessageUpdate('m-1', 'ship it'));
  rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'idle' });
  rig.acpClient.emitReplayComplete(CHAT_ID);
  await flushMicrotasks();
  vi.mocked(getChat).mockResolvedValue(makeChat({ isRunning: false, processState: 'idle' }));

  const [failed] = Object.values(rig.ctrl.getState().pendingUserMessages);
  await rig.ctrl.retryMessage(failed!.clientId);
  // The daemon has the key: it answers with the message it inserted, and starts no turn.
  rig.acpClient.promptCalls[1]!.insert('m-1');

  await vi.waitFor(() => expect(rig.ctrl.getState().runState.type).toBe('idle'));
  expect(rig.ctrl.getState().pendingUserMessages).toEqual({});
});

const REFUSED = {
  code: PROMPT_REFUSED,
  message: 'Prompt refused',
  data: { '_mainframe.dev': { reason: 'Could not confirm that the agent received this message (timed out)' } },
};
const WITHDRAWN = {
  code: -32800,
  message: 'Request cancelled',
  data: { '_mainframe.dev': { withdrawn: 'session_cancel' } },
};
const IDLE = { isRunning: false, processState: 'idle' } as const;
const WORKING = { isRunning: true, processState: 'working' } as const;

it.each([
  { name: 'inserted, settles once the held idle lands', idle: true, read: IDLE, answer: 'insert', run: 'idle' },
  { name: 'inserted, settles when no idle comes at all', idle: false, read: IDLE, answer: 'insert', run: 'idle' },
  {
    name: 'inserted, keeps running while the daemon runs a turn',
    idle: false,
    read: WORKING,
    answer: 'insert',
    run: 'running',
  },
  { name: 'refused, settles when no idle comes at all', idle: false, read: IDLE, answer: 'refuse', run: 'idle' },
  { name: 'refused, settles once the held idle lands', idle: true, read: IDLE, answer: 'refuse', run: 'idle' },
  {
    name: 'refused, keeps running while the daemon runs a turn',
    idle: false,
    read: WORKING,
    answer: 'refuse',
    run: 'running',
  },
  { name: 'withdrawn, settles when no idle comes at all', idle: false, read: IDLE, answer: 'withdraw', run: 'idle' },
] as const)('a Retry pressed before the catch-up ends, on the run the daemon confirmed, $name', async (c) => {
  const rig = makeController();
  await rig.ctrl.sendMessage(makeMsg('ship it', [makeCompleteAttachment('plan.png')]));
  rig.acpClient.holdReplay = true;
  rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  rig.acpClient.emitUpdate(CHAT_ID, userMessageUpdate('m-1', 'ship it'));
  rig.acpClient.promptCalls[0]!.refuse(new PromptConnectionLost());
  await flushMicrotasks();
  // The socket dropped the turn's idle; the catch-up holds what it replays until it ends.
  rig.acpClient.emitReconnect();
  await flushMicrotasks();
  rig.acpClient.emitUpdate(CHAT_ID, userMessageUpdate('m-1', 'ship it'));
  if (c.idle) rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'idle' });
  vi.mocked(getChat).mockResolvedValue(makeChat(c.read));

  const [failed] = Object.values(rig.ctrl.getState().pendingUserMessages);
  const retrying = rig.ctrl.retryMessage(failed!.clientId);
  rig.acpClient.emitReplayComplete(CHAT_ID);
  await retrying;
  const [lost, retried] = rig.acpClient.promptCalls;
  if (c.answer === 'insert') retried!.insert('m-1');
  else retried!.refuse(c.answer === 'refuse' ? REFUSED : WITHDRAWN);

  await vi.waitFor(() => expect(rig.ctrl.getState().pendingUserMessages[failed!.clientId]?.status).not.toBe('pending'));
  await flushMicrotasks();
  expect(rig.ctrl.getState().runState.type).toBe(c.run);
  if (c.answer === 'insert') expect(rig.ctrl.getState().pendingUserMessages).toEqual({});
  if (c.answer !== 'refuse') return;
  // Still recoverable: the same prompt, under the same key, with the files it uploaded.
  expect(rig.ctrl.getState().pendingUserMessages[failed!.clientId]).toMatchObject({
    status: 'failed',
    deliveryUnknown: true,
    attachmentIds: ['att-1'],
  });
  await rig.ctrl.retryMessage(failed!.clientId);
  expect(rig.acpClient.promptCalls[2]!.request).toEqual(lost!.request);
  expect(retried!.request).toEqual(lost!.request);
});
