/** `AcpChatController.sendMessage`: what reaches the agent, what the thread shows meanwhile, and what is refused. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppendMessage } from '@assistant-ui/react';
import type { CustomCommand, PromptResponse, PromptSendMeta } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

import { mfToast } from '@/lib/toast';
import { uploadAttachments } from '../../../../lib/api/attachments';
import { publishCommands } from '../../commands/command-registry';
import type { AcpChatController } from '../acp-chat-controller';
import { wantsSteer, withSteer } from '../steer';
import { onUserSent } from '../user-sent';
import { CHAT_ID, PORT, makeChat, makeCompleteAttachment, makeController, makeMsg } from './acp-test-kit';

const COMMANDS: CustomCommand[] = [
  { name: 'launch-config', description: 'Generate .mainframe/launch.json for this project', source: 'mainframe' },
  { name: 'compact', description: 'Compact the conversation', source: 'claude' },
];

const meta = (sendMeta: PromptSendMeta) => ({ _meta: { '_mainframe.dev': sendMeta } });
const pendings = (ctrl: AcpChatController) => Object.values(ctrl.getState().pendingUserMessages);

const heard = vi.fn();
let stopHearing: () => void;

beforeEach(() => {
  vi.clearAllMocks();
  publishCommands(COMMANDS);
  stopHearing = onUserSent(CHAT_ID, heard);
});
afterEach(() => stopHearing());

it('shows and announces a send at once, then prompts with the trimmed text', async () => {
  const otherChat = vi.fn();
  const stopOther = onUserSent('chat-other', otherChat);
  const { ctrl, acpClient } = makeController();

  const sending = ctrl.sendMessage(makeMsg('  hello world  '));
  expect(pendings(ctrl)).toEqual([expect.objectContaining({ text: 'hello world', status: 'pending' })]);
  expect(heard).toHaveBeenCalledOnce();
  await sending;

  expect(acpClient.promptCalls).toEqual([{ sessionId: CHAT_ID, text: 'hello world', extra: {} }]);
  expect(uploadAttachments).not.toHaveBeenCalled();

  stopHearing();
  await ctrl.sendMessage(makeMsg('again'));
  expect(heard).toHaveBeenCalledOnce();
  expect(otherChat).not.toHaveBeenCalled();
  stopOther();
});

it.each(['attach this', ''])('uploads the files, then prompts with their ids (text: "%s")', async (text) => {
  vi.mocked(uploadAttachments).mockResolvedValueOnce(['id-001', 'id-002']);
  const { ctrl, acpClient } = makeController();

  await ctrl.sendMessage(makeMsg(text, [makeCompleteAttachment('photo.png')]));

  expect(uploadAttachments).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, [
    { name: 'photo.png', mediaType: 'image/png', data: 'aGVsbG8=' },
  ]);
  expect(acpClient.promptCalls).toEqual([
    { sessionId: CHAT_ID, text, extra: meta({ attachmentIds: ['id-001', 'id-002'] }) },
  ]);
});

it.each([
  ['a command', '/launch-config', COMMANDS, meta({ command: { name: 'launch-config', source: 'mainframe' } })],
  ['an adapter’s command', '/compact', COMMANDS, meta({ command: { name: 'compact', source: 'claude' } })],
  ['a command and prose, as prose', '/launch-config for the api package', COMMANDS, {}],
  ['an unknown command, as prose', '/not-a-command', COMMANDS, {}],
  ['a command before the list loads, as prose', '/launch-config', [], {}],
])('sends %s', async (_case, text, published, extra) => {
  publishCommands(published);
  const { ctrl, acpClient } = makeController();
  await ctrl.sendMessage(makeMsg(text));
  expect(acpClient.promptCalls).toEqual([{ sessionId: CHAT_ID, text, extra }]);
});

it.each([
  ['nothing', makeMsg('')],
  ['only spaces', makeMsg('   ')],
  ['a message that is not the user’s', { ...makeMsg('assistant says hi'), role: 'assistant' } as AppendMessage],
])('does nothing with %s to send', async (_case, message) => {
  const { ctrl, acpClient } = makeController();
  await ctrl.sendMessage(message);
  expect(acpClient.promptCalls).toEqual([]);
  expect(uploadAttachments).not.toHaveBeenCalled();
  expect(pendings(ctrl)).toEqual([]);
  expect(ctrl.getState().runState).toEqual({ type: 'idle' });
  expect(heard).not.toHaveBeenCalled();
});

it('refuses to send while the working directory is missing, and says which one', async () => {
  const { ctrl, ws, acpClient } = makeController();
  ctrl.subscribeLive();
  ws.pushEvent({
    type: 'chat.updated',
    chat: makeChat({ directoryMissing: true, missingDirectoryPath: '/gone/proj' }),
  });
  await ctrl.sendMessage(makeMsg('hello'));

  expect(acpClient.promptCalls).toEqual([]);
  expect(pendings(ctrl)).toEqual([]);
  expect(ctrl.getState().runState).toEqual({ type: 'idle' });
  expect(heard).not.toHaveBeenCalled();
  expect(mfToast.error).toHaveBeenCalledExactlyOnceWith(expect.any(String), { description: '/gone/proj' });

  ws.pushEvent({ type: 'chat.updated', chat: makeChat({ directoryMissing: false }) });
  await ctrl.sendMessage(makeMsg('hello'));
  expect(acpClient.promptCalls).toHaveLength(1);
});

const failure = new Error('network timeout');
it.each([
  ['upload', () => Promise.reject(failure), 0],
  ['send', () => Promise.resolve(['id-1']), 1],
])('keeps a message that fails at the %s stage, with the error', async (stage, upload, prompts) => {
  vi.mocked(uploadAttachments).mockImplementationOnce(upload);
  const { ctrl, acpClient } = makeController();
  const prompt = vi.spyOn(acpClient, 'prompt').mockRejectedValue(failure);

  await expect(ctrl.sendMessage(makeMsg('look', [makeCompleteAttachment('a.png')]))).rejects.toBe(failure);

  expect(prompt).toHaveBeenCalledTimes(prompts);
  expect(ctrl.getState().runState).toEqual({ type: 'error', error: failure });
  expect(pendings(ctrl)).toEqual([expect.objectContaining({ status: 'failed', error: failure, stage })]);

  ctrl.markAttachmentsRestoredForFailure(failure);
  expect(pendings(ctrl)).toEqual([expect.objectContaining({ stage, attachmentsRestored: true })]);
});

it('a queued send leaves the thread and keeps its previews under the daemon’s attachment ids', async () => {
  vi.mocked(uploadAttachments).mockResolvedValueOnce(['id-001']);
  const { ctrl, acpClient } = makeController();
  vi.spyOn(acpClient, 'prompt').mockResolvedValue(meta({ position: 1 } as PromptSendMeta) as PromptResponse);

  await ctrl.sendMessage(makeMsg('later', [makeCompleteAttachment('photo.png')]));

  expect(ctrl.getState().queuedAttachmentPreviews).toEqual({
    'id-001': { name: 'photo.png', mediaType: 'image/png', data: 'aGVsbG8=' },
  });
  expect(pendings(ctrl)).toEqual([]);
});

it('asks for Steer without losing or changing the run config’s other data; only a literal true counts', () => {
  const runConfig = { custom: { other: 'kept' } };
  expect(withSteer(runConfig)).toEqual({ custom: { other: 'kept', mainframeSteer: true } });
  expect(runConfig).toEqual({ custom: { other: 'kept' } });
  expect(wantsSteer({ runConfig: { custom: { mainframeSteer: 'yes' } } })).toBe(false);
});
