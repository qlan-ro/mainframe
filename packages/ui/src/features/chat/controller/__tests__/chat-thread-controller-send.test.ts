/** `AcpChatController.sendMessage`: what reaches the agent, what the thread shows meanwhile, and what is refused. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import type { AppendMessage } from '@assistant-ui/react';
import type { CustomCommand, PromptSendMeta } from '@qlan-ro/mainframe-types';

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
import { TranscriptProjector } from '../transcript-projector';
import {
  CHAT_ID,
  PORT,
  flushMicrotasks,
  makeChat,
  makeCompleteAttachment,
  makeController,
  makeMsg,
  userMessageUpdate,
  type FakeAcpClient,
} from './acp-test-kit';

const COMMANDS: CustomCommand[] = [
  { name: 'launch-config', description: 'Generate .mainframe/launch.json for this project', source: 'mainframe' },
];

const meta = (sendMeta: PromptSendMeta) => ({ _meta: { '_mainframe.dev': sendMeta } });
const pendings = (ctrl: AcpChatController) => Object.values(ctrl.getState().pendingUserMessages);
const requests = ({ promptCalls }: FakeAcpClient) => promptCalls.map(({ request }) => request);
/** A logical send: its text, under a key of its own. */
const prompted = (text: string, extra: object = {}) => ({
  sessionId: CHAT_ID,
  prompt: [{ type: 'text', text }],
  idempotencyKey: expect.any(String),
  ...extra,
});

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

  expect(requests(acpClient)).toEqual([prompted('hello world')]);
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

  await ctrl.sendMessage(makeMsg(text, [makeCompleteAttachment('photo.png'), makeCompleteAttachment('other.png')]));

  expect(uploadAttachments).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, [
    { name: 'photo.png', mediaType: 'image/png', data: 'aGVsbG8=' },
    { name: 'other.png', mediaType: 'image/png', data: 'aGVsbG8=' },
  ]);
  expect(requests(acpClient)).toEqual([prompted(text, meta({ attachmentIds: ['id-001', 'id-002'] }))]);
});

it('keeps the send out of the conversation when only one of two files uploaded', async () => {
  vi.mocked(uploadAttachments).mockResolvedValueOnce(['one']);
  const { ctrl, acpClient } = makeController();
  const files = [makeCompleteAttachment('first.png'), makeCompleteAttachment('second.png')];
  await expect(ctrl.sendMessage(makeMsg('both', files))).rejects.toThrow('Could not upload all the files.');
  expect(requests(acpClient)).toEqual([]);
  expect(pendings(ctrl)).toMatchObject([{ status: 'failed', text: 'both' }]);
});

it.each([
  ['a command', '/launch-config'],
  ['a command with input', '/launch-config for the api package'],
  ['an unknown command', '/not-a-command'],
])('sends %s as typed, for the server to recognise', async (_case, text) => {
  publishCommands(COMMANDS);
  const { ctrl, acpClient } = makeController();
  await ctrl.sendMessage(makeMsg(text));
  expect(requests(acpClient)).toEqual([prompted(text)]);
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

it.each([
  ['upload', new Error('network timeout'), 0],
  ['send', new NotSentError('connection closed'), 1],
])('keeps a message that fails at the %s stage, with the error', async (stage, failure, prompts) => {
  vi.mocked(uploadAttachments).mockImplementationOnce(() =>
    stage === 'upload' ? Promise.reject(failure) : Promise.resolve(['id-1']),
  );
  const { ctrl, acpClient } = makeController();
  acpClient.prompts.start.mockImplementation(() => {
    throw failure;
  });

  await expect(ctrl.sendMessage(makeMsg('look', [makeCompleteAttachment('a.png')]))).rejects.toBe(failure);

  expect(acpClient.prompts.start).toHaveBeenCalledTimes(prompts);
  expect(ctrl.getState().runState).toEqual({ type: 'error', error: failure });
  expect(pendings(ctrl)).toEqual([expect.objectContaining({ status: 'failed', error: failure, stage })]);
});

it('a queued send leaves the thread, keeps its previews under the daemon’s attachment ids, and goes once inserted', async () => {
  vi.mocked(uploadAttachments).mockResolvedValueOnce(['id-001']);
  const { ctrl, acpClient } = makeController(CHAT_ID, { capabilities: { queuedPrompts: true } });
  const shown = () => new TranscriptProjector().projectMessages(ctrl.getState()).map(({ id }) => id);
  await ctrl.sendMessage(makeMsg('first'));
  const [first] = shown();

  await ctrl.sendMessage(makeMsg('later', [makeCompleteAttachment('photo.png')]));

  expect(ctrl.getState().queuedAttachmentPreviews).toEqual({
    'id-001': { name: 'photo.png', mediaType: 'image/png', data: 'aGVsbG8=' },
  });
  expect(shown()).toEqual([first]);
  acpClient.promptCalls[1]!.insert('message:0:top:later');
  await flushMicrotasks();
  acpClient.emitUpdate(CHAT_ID, userMessageUpdate('message:0:top:later', 'later'));
  expect(pendings(ctrl).map(({ text }) => text)).toEqual(['first']);
});

it('asks for Steer without losing or changing the run config’s other data; only a literal true counts', () => {
  const runConfig = { custom: { other: 'kept' } };
  expect(withSteer(runConfig)).toEqual({ custom: { other: 'kept', mainframeSteer: true } });
  expect(runConfig).toEqual({ custom: { other: 'kept' } });
  expect(wantsSteer({ runConfig: { custom: { mainframeSteer: 'yes' } } })).toBe(false);
});
