// @vitest-environment jsdom
/** Sending from the composer: steered, queued or plain, with attachments, and what a failure gives back. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { AppendMessage } from '@assistant-ui/react';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));

import { mfToast } from '@/lib/toast';
import { uploadAttachments } from '../../../../lib/api/attachments';
import { publishCommands } from '../../commands/command-registry';
import { composeMessage } from '../../composer/draft-content/compose-message';
import {
  draftItemsOf,
  holdSentCaptures,
  restoreSentCapture,
  useDraftContent,
  type DraftCapture,
} from '../../composer/draft-content/draft-content-store';
import { getUnsent, holdUnsent, unsentMetadata } from '../../composer/unsent/unsent-store';
import { sendChatMessage } from '../chat-actions';
import { withSteer } from '../steer';
import { CHAT, makeHost, PORT, type HostRig } from './chat-action-kit';
import { makeCompleteAttachment, makeMsg } from './acp-test-kit';

const upload = vi.mocked(uploadAttachments);

beforeEach(() => {
  vi.clearAllMocks();
  upload.mockResolvedValue(['att-1']);
  publishCommands([{ name: 'launch-config', description: 'Generate launch.json', source: 'mainframe' }]);
  useDraftContent.setState({ byThread: {} });
});

const steered = (message: AppendMessage): AppendMessage => ({ ...message, runConfig: withSteer(undefined) });

it.each([
  { name: 'a steered message mid-turn', message: steered(makeMsg('now')), running: true, meta: { steer: true } },
  { name: 'a plain one mid-turn, which queues', message: makeMsg('later'), running: true, meta: {}, queueing: true },
  { name: 'a steered one with no turn to steer', message: steered(makeMsg('hello')), running: false, meta: {} },
  {
    name: 'a built-in command with input, never steered',
    message: steered(makeMsg('/launch-config for the api')),
    running: true,
    meta: {},
  },
])('sends $name, and pins the transcript to it', async ({ message, running, meta, queueing }) => {
  const { host, events, prompts, sendPrompt } = makeHost({ running });
  if (queueing) sendPrompt.mockResolvedValue({ queued: true, queuedMessageId: 'q-1' });
  const text = (message.content[0] as { text: string }).text;

  await sendChatMessage(host, message);

  expect(prompts()).toEqual([[text, meta]]);
  const shown = events.flatMap((event) => (event.type === 'local.message.queued' ? [event.pending] : []));
  expect(shown).toEqual([expect.objectContaining({ text })]);
  expect(shown[0]!.sendMeta?.steer).toBe('steer' in meta ? true : undefined);
  expect(shown[0]!.queueing).toBe(queueing);
  expect(host.announceUserSend).toHaveBeenCalledOnce();
});

it.each([false, true])('steers with attachments, and says so when it was queued instead (%s)', async (fallback) => {
  const { host, prompts, sendPrompt } = makeHost({ running: true });
  sendPrompt.mockResolvedValue({ queued: true, ...(fallback && { queuedMessageId: 'q-1' }) });

  await sendChatMessage(host, steered(makeMsg('see this', [makeCompleteAttachment('shot.png')])));

  expect(prompts()).toEqual([['see this', { attachmentIds: ['att-1'], steer: true }]]);
  const notice = {
    description: 'The agent couldn’t steer this message with attachments. It will send when the agent is ready.',
  };
  expect(vi.mocked(mfToast.info).mock.calls).toEqual(fallback ? [['Message queued', notice]] : []);
});

const CAPTURE: DraftCapture = {
  id: 'cap-1',
  kind: 'capture',
  type: 'element',
  imageDataUrl: 'data:image/png;base64,AA',
  selector: '.btn',
  note: 'Too wide',
};

function withCapture(...files: NonNullable<AppendMessage['attachments']>): AppendMessage {
  holdSentCaptures('t1', [CAPTURE]);
  const { body, attachments } = composeMessage('Fix it', [CAPTURE]);
  return makeMsg(body, [...attachments, ...files]);
}

it('sends a capture’s image and note, then lets go of it', async () => {
  const { host, prompts } = makeHost();

  await sendChatMessage(host, withCapture());

  expect(upload.mock.calls).toEqual([[PORT, CHAT, [{ name: 'element1.png', mediaType: 'image/png', data: 'AA' }]]]);
  expect(prompts()[0]![0]).toContain('"Too wide"');
  expect(draftItemsOf('t1')).toEqual([]);
  expect(restoreSentCapture('cap-1')).toBe(false);
});

const uploadFails = () => void upload.mockRejectedValue(new Error('413'));
const sendFails = ({ sendPrompt }: HostRig) => void sendPrompt.mockRejectedValue(new Error('offline'));

// `attachmentsRestored` hides Retry, which is text-only: true only when everything attached is back in the composer.
it.each([
  { name: 'the upload', fail: uploadFails, message: () => withCapture(), back: [CAPTURE], restored: true },
  { name: 'the send', fail: sendFails, message: () => withCapture(), back: [CAPTURE], restored: true },
  {
    name: 'one that also had a file',
    fail: uploadFails,
    message: () => withCapture(makeCompleteAttachment('a.png')),
    back: [CAPTURE],
    restored: undefined,
  },
  { name: 'one with nothing attached', fail: sendFails, message: () => makeMsg('hi'), back: [], restored: undefined },
])('gives the draft its captures back after a failure of $name', async ({ fail, message, back, restored }) => {
  const rig = makeHost();
  fail(rig);

  await expect(sendChatMessage(rig.host, message())).rejects.toThrow();

  expect(draftItemsOf('t1')).toEqual(back);
  expect(rig.pending()).toMatchObject({ status: 'failed' });
  expect(rig.pending()!.attachmentsRestored).toBe(restored);
});

it.each([
  ['hi', { directoryMissing: true }, 'The working directory is missing.'],
  ['', undefined, 'There is nothing in it to send.'],
])('keeps a draft’s first message (%j) that cannot be sent, with the reason', async (text, chat, reason) => {
  const draft = { text, items: [], attachments: [], references: {} };
  const id = holdUnsent({ threadId: CHAT, draft, sent: [] });
  const { host, prompts } = makeHost({ chat });

  await sendChatMessage(host, { ...makeMsg(text), metadata: unsentMetadata(id) } as unknown as AppendMessage);

  expect(prompts()).toEqual([]);
  expect(getUnsent(id)?.failure).toEqual({ reason, delivery: 'none' });
});
