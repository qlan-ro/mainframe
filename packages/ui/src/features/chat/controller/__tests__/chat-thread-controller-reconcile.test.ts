/**
 * When the daemon's copy of a message replaces the optimistic one: matched by text, oldest first, one
 * for one, however late it comes, and never against a message that was already in the history.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn().mockResolvedValue(['id-1']) }));
vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
}));

import { STAGED } from './acp-plane-kit';
import { CHAT_ID, flushMicrotasks, makeCompleteAttachment, makeController, makeMsg } from './acp-test-kit';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const created = { _meta: { '_mainframe.dev': { created: true } } };
/** `null` is a message of one image and no text. */
const echo = (messageId: string, text: string | null): SessionUpdate => ({
  sessionUpdate: 'user_message',
  messageId,
  content: [text === null ? { type: 'image', mimeType: 'image/png', data: 'aGVsbG8=' } : { type: 'text', text }],
  ...created,
});

it.each<[string, { sent: Array<string | null>; echoed: Array<string | null>; left: number[] }]>([
  ['an image by an image', { sent: [null], echoed: [null], left: [] }],
  ['no image by a text', { sent: [null], echoed: ['some other message'], left: [0] }],
  ['no text by an image', { sent: ['hello'], echoed: [null], left: [0] }],
  ['a text whatever its spacing', { sent: ['  Hello   World  '], echoed: ['Hello World'], left: [] }],
  ['no text by another', { sent: ['hello'], echoed: ['goodbye'], left: [0] }],
  ['the oldest of two equals by one echo', { sent: ['same', ' same '], echoed: ['same'], left: [1] }],
  ['both by two', { sent: ['same', 'same'], echoed: ['same', 'same'], left: [] }],
  ['the one that echoed', { sent: ['first', 'second'], echoed: ['second'], left: [0] }],
])('replaces %s, even minutes later', async (_name, { sent, echoed, left }) => {
  const { ctrl, acpClient } = makeController();
  for (const text of sent) {
    await ctrl.sendMessage(text === null ? makeMsg('', [makeCompleteAttachment('photo.png')]) : makeMsg(text));
  }
  const pending = Object.keys(ctrl.getState().pendingUserMessages);
  expect(pending).toHaveLength(sent.length);

  vi.advanceTimersByTime(11 * 60 * 1000);
  for (const [index, text] of echoed.entries()) acpClient.emitUpdate(CHAT_ID, echo(`srv-${index}`, text));

  expect(Object.keys(ctrl.getState().pendingUserMessages)).toEqual(left.map((index) => pending[index]));
});

it.each([
  ['without markers', null],
  ['with staged replays', STAGED],
])('does not take the history for an echo, replayed or not (a daemon %s)', async (_name, capabilities) => {
  const { ctrl, acpClient } = makeController(CHAT_ID, { capabilities, holdReplay: capabilities !== null });
  const pending = () => Object.values(ctrl.getState().pendingUserMessages).map(({ text, status }) => [text, status]);
  const replayHistory = async () => {
    await flushMicrotasks();
    acpClient.emitUpdate(CHAT_ID, echo('hist-1', 'hello'));
    acpClient.emitUpdate(CHAT_ID, echo('hist-2', 'continue'));
  };
  const loading = ctrl.load();
  await replayHistory();
  if (capabilities) acpClient.emitReplayComplete(CHAT_ID);
  await loading;
  await ctrl.sendMessage(makeMsg('continue'));

  // Any other update converts the whole transcript again.
  acpClient.emitUpdate(CHAT_ID, {
    sessionUpdate: 'agent_message',
    messageId: 'a1',
    content: [{ type: 'text', text: 'thinking…' }],
    ...created,
  });
  expect(pending()).toEqual([['continue', 'pending']]);
  acpClient.emitResync(CHAT_ID);
  await replayHistory();
  expect(pending()).toEqual([['continue', 'pending']]);
  if (capabilities) acpClient.emitReplayComplete(CHAT_ID);
  expect(pending()).toEqual([['continue', 'pending']]);

  acpClient.emitUpdate(CHAT_ID, echo('live-1', 'continue'));
  expect(pending()).toEqual([]);
});

it('still shows a send as failed when its echo had already replaced it', async () => {
  const { ctrl, acpClient } = makeController();
  acpClient.prompt = async () => {
    acpClient.emitUpdate(CHAT_ID, echo('srv-1', 'flaky send'));
    expect(ctrl.getState().pendingUserMessages).toEqual({});
    throw new Error('socket closed');
  };

  await expect(ctrl.sendMessage(makeMsg('flaky send'))).rejects.toThrow('socket closed');

  expect(Object.values(ctrl.getState().pendingUserMessages)).toEqual([
    expect.objectContaining({ status: 'failed', text: 'flaky send' }),
  ]);
});
