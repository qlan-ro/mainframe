// @vitest-environment jsdom
/** A Stop that overtakes a send of this window before its prompt is written: the send never goes out, and comes back once. */
import { add } from '@/features/chat/outbox/__tests__/outbox-kit';
import { getRecord, outboxMetadata, recordsOf } from '@/features/chat/outbox/outbox';
import { heldRows, resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AppendMessage } from '@assistant-ui/react';
import { PROMPT_REFUSED } from '@qlan-ro/mainframe-types';
import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
  unarchiveNativeSession: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));

import { uploadAttachments } from '../../../../lib/api/attachments';
import { getChat, unarchiveNativeSession } from '../../../../lib/api/chats';
import { withSteer } from '../steer';
import { deferred } from './acp-plane-kit';
import {
  CHAT_ID,
  flushMicrotasks,
  makeChat,
  makeCompleteAttachment,
  makeController,
  makeMsg,
  type ControllerRig,
} from './acp-test-kit';

const held = () => heldRows(CHAT_ID);
const written = ({ acpClient }: ControllerRig) => acpClient.promptCalls.map(({ text }) => text);
const pending = ({ ctrl }: ControllerRig) => Object.values(ctrl.getState().pendingUserMessages);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetOutbox();
  vi.mocked(getChat).mockResolvedValue(makeChat({ isRunning: false }));
  vi.mocked(uploadAttachments).mockResolvedValue(['att-1']);
});

async function loaded(running: boolean, options: Parameters<typeof makeController>[1] = {}) {
  const rig = makeController(CHAT_ID, options);
  await rig.ctrl.load();
  if (running) rig.acpClient.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'running' });
  return rig;
}

/** Sends `message` with its upload held, and Stops while it uploads. */
async function stopDuringUpload(rig: ControllerRig, message: AppendMessage) {
  const upload = deferred<string[]>();
  vi.mocked(uploadAttachments).mockReturnValueOnce(upload.promise);
  const send = rig.ctrl.sendMessage(message);
  await flushMicrotasks();
  await rig.ctrl.cancel();
  upload.resolve(['att-1']);
  await send;
  await flushMicrotasks();
}

it.each([
  ['an idle chat, whose Stop showed for the send alone', false],
  ['a running turn', true],
])('in %s, a send a Stop overtook while it uploaded comes back as a held row with its files', async (_n, running) => {
  const rig = await loaded(running);

  await stopDuringUpload(rig, makeMsg('later', [makeCompleteAttachment('a.png')]));

  expect(written(rig)).toEqual([]);
  expect(rig.acpClient.cancelCalls).toEqual([CHAT_ID]);
  expect(held()).toMatchObject([{ content: 'later', attachmentIds: ['att-1'], state: 'returned' }]);
  expect(recordsOf(CHAT_ID)).toHaveLength(1);
  expect(pending(rig)).toEqual([]);
  expect(rig.ctrl.getState().runState.type).not.toBe('running');
});

it.each([
  ['text with an image', 'look'],
  ['an image alone', ''],
])('%s a Stop overtook while the chat loaded keeps its file through a failed Retry upload', async (_n, text) => {
  const rig = makeController(CHAT_ID);
  const chat = deferred<ReturnType<typeof makeChat>>();
  vi.mocked(getChat).mockReturnValueOnce(chat.promise);
  const send = rig.ctrl.sendMessage(makeMsg(text, [makeCompleteAttachment('a.png')]));
  await flushMicrotasks();
  const stopping = rig.ctrl.cancel();
  chat.resolve(makeChat({ isRunning: false }));
  await Promise.all([send, stopping]);
  await flushMicrotasks();

  expect(uploadAttachments).not.toHaveBeenCalled();
  expect(written(rig)).toEqual([]);
  expect(held()).toEqual([]);
  const [failed] = pending(rig);
  expect(failed).toMatchObject({ status: 'failed', text, attachments: [{ name: 'a.png' }] });
  expect(failed).not.toHaveProperty('deliveryUnknown');

  vi.mocked(uploadAttachments).mockRejectedValueOnce(new Error('upload failed'));
  await expect(rig.ctrl.retryMessage(failed!.clientId)).rejects.toThrow('upload failed');
  expect(written(rig)).toEqual([]);
  expect(pending(rig)).toMatchObject([{ status: 'failed', text, attachments: [{ name: 'a.png' }] }]);

  await rig.ctrl.retryMessage(failed!.clientId);
  expect(uploadAttachments).toHaveBeenCalledTimes(2);
  expect(written(rig)).toEqual([text]);
  const { request } = rig.acpClient.promptCalls[0]!;
  expect(request._meta).toMatchObject({ '_mainframe.dev': { attachmentIds: ['att-1'] } });
  expect(request.idempotencyKey).toBe(failed!.idempotencyKey);
});

it('a draft’s first message a Stop overtook goes back to its composer once, never sent', async () => {
  const draft = { text: 'first', items: [], attachments: [], references: {} };
  const id = add({ chat: CHAT_ID, draft, first: true });
  const rig = await loaded(false);
  const message = { ...makeMsg('first', [makeCompleteAttachment('a.png')]), metadata: outboxMetadata(id) };

  await stopDuringUpload(rig, message as unknown as AppendMessage);

  expect(written(rig)).toEqual([]);
  expect(getRecord(id)).toMatchObject({ state: 'failed', reason: 'It was taken back before the agent got it.' });
  expect(pending(rig)).toMatchObject([{ status: 'failed', attachmentIds: ['att-1'] }]);
  expect(recordsOf(CHAT_ID)).toHaveLength(1);
  expect(held()).toEqual([]);
});

it('keeps what is sent after the Stop, and writes it once', async () => {
  const rig = await loaded(true);
  const upload = deferred<string[]>();
  vi.mocked(uploadAttachments).mockReturnValueOnce(upload.promise);
  const overtaken = rig.ctrl.sendMessage(makeMsg('before', [makeCompleteAttachment('a.png')]));
  await flushMicrotasks();

  await rig.ctrl.cancel();
  await rig.ctrl.sendMessage(makeMsg('after'));
  upload.resolve(['att-1']);
  await overtaken;

  expect(written(rig)).toEqual(['after']);
  expect(held().map(({ content }) => content)).toEqual(['before']);
});

it('a Retry a Stop overtook fails again as it was, under the same key, and sends nothing', async () => {
  const rig = await loaded(false);
  await rig.ctrl.sendMessage(makeMsg('ship it'));
  rig.acpClient.promptCalls[0]!.refuse(new PromptConnectionLost());
  await flushMicrotasks();
  const [failed] = pending(rig);
  const unarchived = deferred<undefined>();
  vi.mocked(unarchiveNativeSession).mockReturnValueOnce(unarchived.promise);

  const retry = rig.ctrl.retryMessage(failed!.clientId, 'unarchive_native_session');
  await flushMicrotasks();
  await rig.ctrl.cancel();
  unarchived.resolve(undefined);
  await retry;

  expect(written(rig)).toEqual(['ship it']);
  expect(pending(rig)).toMatchObject([
    { status: 'failed', deliveryUnknown: true, idempotencyKey: failed!.idempotencyKey },
  ]);
  expect(recordsOf(CHAT_ID)).toMatchObject([{ state: 'uncertain', message: { text: 'ship it' } }]);
});

it('a steer the agent refused after a Stop is held, not sent again as a queued prompt', async () => {
  const rig = await loaded(true);
  await rig.ctrl.sendMessage({ ...makeMsg('also this'), runConfig: withSteer(undefined) });

  await rig.ctrl.cancel();
  rig.acpClient.promptCalls[0]!.refuse({
    code: PROMPT_REFUSED,
    message: 'Prompt refused',
    data: { '_mainframe.dev': { reason: 'No turn to join', neverDelivered: true } },
  });
  await flushMicrotasks();

  expect(written(rig)).toEqual(['also this']);
  expect(held()).toMatchObject([{ content: 'also this', state: 'returned' }]);
  expect(recordsOf(CHAT_ID)).toHaveLength(1);
  expect(pending(rig)).toEqual([]);
});
