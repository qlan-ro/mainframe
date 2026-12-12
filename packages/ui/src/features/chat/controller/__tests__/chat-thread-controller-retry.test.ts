/** `AcpChatController.retryMessage`: Retry on a "Failed to send" bubble. */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
  unarchiveNativeSession: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

import { mfToast } from '@/lib/toast';
import { uploadAttachments } from '../../../../lib/api/attachments';
import { unarchiveNativeSession } from '../../../../lib/api/chats';
import { publishCommands } from '../../commands/command-registry';
import { withSteer } from '../steer';
import { TranscriptProjector } from '../transcript-projector';
import { onUserSent } from '../user-sent';
import { CHAT_ID, PORT, makeChat, makeCompleteAttachment, makeController, makeMsg } from './acp-test-kit';

/** A controller whose one send failed at its upload. */
async function afterFailedUpload(text = 'retry me') {
  const rig = makeController();
  vi.mocked(uploadAttachments).mockRejectedValueOnce(new Error('boom'));
  await rig.ctrl.sendMessage(makeMsg(text, [makeCompleteAttachment('f.png')])).catch(() => {});
  const [clientId] = Object.keys(rig.ctrl.getState().pendingUserMessages);
  const pending = () => rig.ctrl.getState().pendingUserMessages[clientId!];
  expect(pending()).toMatchObject({ status: 'failed', stage: 'upload' });
  vi.mocked(uploadAttachments).mockClear();
  return { ...rig, clientId: clientId!, pending };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(uploadAttachments).mockReset();
});

it('prompts again with the text alone, and the message is pending once more', async () => {
  const { ctrl, acpClient, clientId, pending } = await afterFailedUpload();
  const heard = vi.fn();
  const stop = onUserSent(CHAT_ID, heard);

  await ctrl.retryMessage(clientId);

  expect(acpClient.promptCalls).toEqual([{ sessionId: CHAT_ID, text: 'retry me', extra: {} }]);
  expect(uploadAttachments).not.toHaveBeenCalled();
  expect(unarchiveNativeSession).not.toHaveBeenCalled();
  expect(pending()).toMatchObject({ status: 'pending' });
  expect(pending()).not.toHaveProperty('error');
  expect(pending()).not.toHaveProperty('stage');
  expect(ctrl.getState().runState.type).toBe('running');
  expect(heard).toHaveBeenCalledOnce();
  stop();
});

it('unarchives the provider session first when asked to, and prompts only once that worked', async () => {
  const { ctrl, acpClient, clientId, pending } = await afterFailedUpload();
  vi.mocked(unarchiveNativeSession).mockRejectedValueOnce(new Error('thread not found'));

  await expect(ctrl.retryMessage(clientId, 'unarchive_native_session')).rejects.toThrow('thread not found');
  expect(acpClient.promptCalls).toEqual([]);
  expect(pending()?.status).toBe('failed');

  await ctrl.retryMessage(clientId, 'unarchive_native_session');
  expect(unarchiveNativeSession).toHaveBeenLastCalledWith(PORT, CHAT_ID);
  expect(acpClient.promptCalls).toHaveLength(1);
});

it('leaves the failed message alone while the working directory is missing, or for an unknown id', async () => {
  const { ctrl, ws, acpClient, clientId, pending } = await afterFailedUpload();
  const failed = pending();
  ctrl.subscribeLive();
  await ctrl.retryMessage('does-not-exist');
  expect(mfToast.error).not.toHaveBeenCalled();

  ws.pushEvent({
    type: 'chat.updated',
    chat: makeChat({ directoryMissing: true, missingDirectoryPath: '/gone/proj' }),
  });
  await ctrl.retryMessage(clientId);
  expect(mfToast.error).toHaveBeenCalledExactlyOnceWith(expect.any(String), { description: '/gone/proj' });
  expect(acpClient.promptCalls).toEqual([]);
  expect(pending()).toBe(failed);

  ws.pushEvent({ type: 'chat.updated', chat: makeChat({ directoryMissing: false }) });
  await ctrl.retryMessage(clientId);
  expect(acpClient.promptCalls).toHaveLength(1);
});

it('a retry that fails in its turn is at the send stage, and the next one is still the same command', async () => {
  publishCommands([{ name: 'review', description: 'Review the diff', source: 'mainframe' }]);
  const { ctrl, acpClient, clientId, pending } = await afterFailedUpload('/review');
  vi.spyOn(acpClient, 'prompt').mockRejectedValueOnce(new Error('socket closed'));

  await expect(ctrl.retryMessage(clientId)).rejects.toThrow('socket closed');
  expect(pending()).toMatchObject({ status: 'failed', stage: 'send' });

  await ctrl.retryMessage(clientId);
  expect(acpClient.prompt).toHaveBeenLastCalledWith(CHAT_ID, '/review', {
    _meta: { '_mainframe.dev': { command: { name: 'review', source: 'mainframe' } } },
  });
});

it('uploads a steered image again, and shows it once when its queue row comes before the answer', async () => {
  vi.mocked(uploadAttachments).mockResolvedValueOnce(['first-upload']).mockResolvedValueOnce(['retry-upload']);
  const { ctrl, acpClient } = makeController();
  await ctrl.sendMessage(makeMsg('Start the review'));
  const shown = () => new TranscriptProjector().projectMessages(ctrl.getState()).map(({ id }) => id);
  const [starter] = shown();
  const refusal = new Error('Prompt refused');
  const shownBeforeTheAnswer: string[][] = [];
  acpClient.prompt = vi
    .fn()
    .mockRejectedValueOnce(refusal)
    .mockImplementationOnce(async () => {
      const row = { chatId: CHAT_ID, content: 'Check the rain plan', timestamp: '2026-12-08T10:00:00.000Z' };
      acpClient.emitQueueState(CHAT_ID, [
        { ...row, messageId: 'steered', uuid: 'steered', steered: true, attachmentIds: ['retry-upload'] },
      ]);
      shownBeforeTheAnswer.push(shown());
      return {};
    });

  const steer = {
    ...makeMsg('Check the rain plan', [makeCompleteAttachment('rain.png')]),
    runConfig: withSteer(undefined),
  };
  await expect(ctrl.sendMessage(steer, undefined, true)).rejects.toBe(refusal);
  const failed = Object.values(ctrl.getState().pendingUserMessages).find(({ status }) => status === 'failed')!;
  expect(failed.steerAttachmentIds).toEqual(['first-upload']);
  await ctrl.retryMessage(failed.clientId);

  expect(shownBeforeTheAnswer).toEqual([['steered', starter]]);
  const uploads = vi.mocked(uploadAttachments).mock.calls;
  expect(uploads).toEqual([uploads[0], uploads[0]]);
  expect(acpClient.prompt).toHaveBeenLastCalledWith(CHAT_ID, 'Check the rain plan', {
    _meta: { '_mainframe.dev': { attachmentIds: ['retry-upload'], steer: true } },
  });
});
