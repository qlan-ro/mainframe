/**
 * When the daemon's copy of a message replaces the optimistic one: the message its prompt was inserted
 * as, whichever of the answer and the message comes first, however late, and never by its text.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
}));

import { recordsOf, useOutbox } from '@/features/chat/outbox/outbox';
import { keyedMessageId } from '../keyed-message-id';
import { projectChatThreadMessages } from '../project-messages';
import { STAGED } from './acp-plane-kit';
import { CHAT_ID, flushMicrotasks, makeController, makeMsg } from './acp-test-kit';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

type PromptCall = ReturnType<typeof makeController>['acpClient']['promptCalls'][number];

const created = { _meta: { '_mainframe.dev': { created: true } } };
const echo = (messageId: string, text: string): SessionUpdate => ({
  sessionUpdate: 'user_message',
  messageId,
  content: [{ type: 'text', text }],
  ...created,
});

it.each([
  ['the answer', true],
  ['the message', false],
])('replaces a send with the message its prompt became, %s first, even minutes later', async (_name, answerFirst) => {
  const { ctrl, acpClient } = makeController();
  await ctrl.sendMessage(makeMsg('same'));
  await ctrl.sendMessage(makeMsg('same'));
  const [, second] = Object.keys(ctrl.getState().pendingUserMessages);
  const answer = async () => {
    acpClient.promptCalls[0]!.insert('srv-1');
    await flushMicrotasks();
  };

  vi.advanceTimersByTime(11 * 60 * 1000);
  if (answerFirst) await answer();
  // The same words under another id are another message.
  acpClient.emitUpdate(CHAT_ID, echo('srv-0', 'same'));
  acpClient.emitUpdate(CHAT_ID, echo('srv-1', 'same'));
  if (!answerFirst) await answer();

  expect(Object.keys(ctrl.getState().pendingUserMessages)).toEqual([second]);
});

/** A send that started a session from a shared issue keeps its record after delivery. */
const ofIssue = (key: string) =>
  useOutbox.setState(({ records }) => ({
    records: records.map((record) =>
      record.key === key
        ? { ...record, cloud: 'a', setup: { taskKey: 'issue:p1:i1', projectId: 'p1', adapterId: 'claude' } }
        : record,
    ),
  }));

it.each<[string, (prompt: PromptCall, messageId: string) => void, boolean?]>([
  ['answered', (prompt: PromptCall, messageId: string) => prompt.insert(messageId)],
  ['cut off by a lost connection', (prompt: PromptCall) => prompt.refuse(new PromptConnectionLost())],
  [
    'cut off, for a shared issue whose record stays',
    (prompt: PromptCall) => prompt.refuse(new PromptConnectionLost()),
    true,
  ],
])('shows a send once when the transcript settled it before its prompt was %s', async (_name, end, issue = false) => {
  const { ctrl, acpClient } = makeController();
  await ctrl.sendMessage(makeMsg('list the files'));
  const [prompt] = acpClient.promptCalls;
  const key = prompt!.request.idempotencyKey!;
  if (issue) ofIssue(key);
  const messageId = await keyedMessageId(CHAT_ID, key);
  acpClient.emitUpdate(CHAT_ID, echo(messageId, 'list the files'));
  await flushMicrotasks();
  expect(projectChatThreadMessages(ctrl.getState()).map((message) => message.id)).toEqual([messageId]);
  await vi.waitFor(() =>
    expect(recordsOf(CHAT_ID).filter((record) => record.key === key && record.state !== 'accepted')).toEqual([]),
  );

  end(prompt!, messageId);
  await flushMicrotasks();

  expect(ctrl.getState().pendingUserMessages).toEqual({});
});

it.each([
  ['without markers', null],
  ['with staged replays', STAGED],
])('does not take the history for its message, replayed or not (a daemon %s)', async (_name, capabilities) => {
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

  acpClient.promptCalls[0]!.insert('live-1');
  await flushMicrotasks();
  expect(pending()).toEqual([['continue', 'pending']]);
  acpClient.emitUpdate(CHAT_ID, echo('live-1', 'continue'));
  expect(pending()).toEqual([]);
});

it('fails a send whose prompt was refused, whatever message with its words came first', async () => {
  const { ctrl, acpClient } = makeController();
  await ctrl.sendMessage(makeMsg('flaky send'));
  acpClient.emitUpdate(CHAT_ID, echo('srv-1', 'flaky send'));

  acpClient.promptCalls[0]!.refuse({ code: -32603, message: 'Internal error' });
  await flushMicrotasks();

  expect(Object.values(ctrl.getState().pendingUserMessages)).toEqual([
    expect.objectContaining({ status: 'failed', text: 'flaky send' }),
  ]);
});
