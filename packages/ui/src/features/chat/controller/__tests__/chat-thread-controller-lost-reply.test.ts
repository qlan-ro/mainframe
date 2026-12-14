/** A written send whose reply a dropped connection lost: never sent again by itself; Retry sends the same prompt. */
import { beforeEach, expect, it, vi } from 'vitest';
import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
  unarchiveNativeSession: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));

import { uploadAttachments } from '../../../../lib/api/attachments';
import { projectChatThreadMessages } from '../project-messages';
import { CHAT_ID, flushMicrotasks, makeCompleteAttachment, makeController, makeMsg } from './acp-test-kit';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(uploadAttachments).mockResolvedValue(['att-1']);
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
  const { ctrl, requests } = await afterLostReplies('ship it');

  expect(requests()).toHaveLength(1);
  const [bubble] = projectChatThreadMessages(ctrl.getState()).slice(-1);
  expect(bubble?.metadata?.custom?.mainframe).toMatchObject({
    deliveryUnknown: true,
    error: expect.stringContaining('may be in the conversation already'),
  });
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
