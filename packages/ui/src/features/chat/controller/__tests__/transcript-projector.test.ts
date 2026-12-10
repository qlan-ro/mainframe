/**
 * `TranscriptProjector` on the confirmed transcript: the status each message gets, and which objects
 * survive from one projection to the next, so an unchanged row does not render again.
 */
import { expect, it } from 'vitest';
import type {
  TranscriptMessageLike,
  TranscriptMessageStatus,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatStateEvent,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { normalizeMessage } from '../../view-model/aui-bridge';
import { TranscriptProjector } from '../transcript-projector';

const authoritative: ChatStateEvent = { type: 'capabilities.updated', authoritativeItemStreaming: true };
const started: ChatStateEvent = { type: 'run.started' };
const cancelling: ChatStateEvent = { type: 'run.cancelling' };
const stopped: ChatStateEvent = { type: 'run.stopped' };
const usage: ChatStateEvent = { type: 'context.usage', percentage: 10, totalTokens: 1, maxTokens: 10 };
const transcript = (...messages: TranscriptMessageLike[]): ChatStateEvent => ({ type: 'transcript.updated', messages });

const message = (id: string, role: TranscriptMessageLike['role'], status?: TranscriptMessageStatus) =>
  ({ id, role, content: [{ type: 'text', text: id }], ...(status && { status }) }) as TranscriptMessageLike;
const answer = (id: string, status?: TranscriptMessageStatus) => message(id, 'assistant', status);
const user = message('user', 'user');
const notice = message('notice', 'system');

const RUNNING: TranscriptMessageStatus = { type: 'running' };
const COMPLETE: TranscriptMessageStatus = { type: 'complete', reason: 'unknown' };
const STOPPED: TranscriptMessageStatus = { type: 'complete', reason: 'stop' };
const CANCELLED: TranscriptMessageStatus = { type: 'incomplete', reason: 'cancelled' };
/** What assistant-ui gives an answer that has none: also "complete", but marked as its own guess. */
const LEFT_ALONE = normalizeMessage(answer('any')).status;

/** One projector over one thread, the way the mounted runtime holds it. */
function thread(...initial: ChatStateEvent[]) {
  const projector = new TranscriptProjector();
  let state = initial.reduce(reduceChatThreadState, createChatThreadState('c1'));
  return {
    show: (...events: ChatStateEvent[]) => {
      state = events.reduce(reduceChatThreadState, state);
      return projector.projectMessages(state);
    },
    repository: () => projector.projectRepository(state),
  };
}

it.each([
  ['authoritative, running', [authoritative, started], [answer('old'), user], [COMPLETE, undefined]],
  ['authoritative, cancelling', [authoritative, cancelling], [answer('old'), user], [COMPLETE, undefined]],
  ['authoritative, idle', [authoritative, stopped], [answer('old'), user], [COMPLETE, undefined]],
  [
    'authoritative, with their own statuses',
    [authoritative, started],
    [answer('old'), answer('streams', RUNNING), answer('stopped', STOPPED), answer('cancelled', CANCELLED), user],
    [COMPLETE, RUNNING, STOPPED, CANCELLED, undefined],
  ],
  ['authoritative, with no answer', [authoritative, started], [user, notice], [undefined, undefined]],
  ['legacy, running', [started], [answer('old'), user, answer('new')], [LEFT_ALONE, undefined, RUNNING]],
  ['legacy, with a user message acknowledged last', [started], [answer('new'), user], [RUNNING, undefined]],
  ['legacy, cancelling', [started, cancelling], [answer('new')], [RUNNING]],
  ['legacy, idle', [], [user, answer('loaded')], [undefined, LEFT_ALONE]],
  ['legacy, with its own status', [started], [answer('old'), answer('new', RUNNING)], [LEFT_ALONE, RUNNING]],
])('gives each message its status: %s', (_mode, events, messages, statuses) => {
  const given = structuredClone(messages);
  const shown = thread(...events).show(transcript(...messages));
  expect(shown.map(({ id }) => id)).toEqual(messages.map(({ id }) => id));
  expect(shown.map((m) => m.status)).toEqual(statuses);
  expect(messages).toEqual(given);
});

it('keeps a message’s object while neither it nor its status changes', () => {
  const legacy = thread(transcript(answer('a1')));
  const [idle] = legacy.show();
  expect(legacy.show(usage)[0]).toBe(idle);
  expect(legacy.repository().messages[0]!.message).toBe(idle);
  const [running] = legacy.show(started);
  expect(running!.status).toEqual(RUNNING);
  expect(legacy.show(usage)[0]).toBe(running);
  expect(legacy.show(stopped)[0]).toBe(idle);

  const current = thread(authoritative, transcript(answer('a1')));
  const [complete] = current.show();
  expect(complete!.status).toEqual(COMPLETE);
  expect(current.show(started)[0]).toBe(complete);
});

it('replaces only the message a chunk changed, and in it only the parts that changed', () => {
  const tool = (toolCallId: string, result: string) => ({
    ...{ type: 'tool-call' as const, toolCallId, toolName: 'Read', args: { file_path: `/${toolCallId}` } },
    result,
  });
  const settled = tool('t1', 'ok');
  const parts = (result: string, text: string): TranscriptMessageLike => ({
    ...answer('live'),
    content: [settled, tool('t2', result), { type: 'text', text }],
  });
  const { show } = thread(authoritative, started);
  const earlier = [answer('old'), user];
  const before = show(transcript(...earlier, parts('partial', 'typing')));
  const after = show(transcript(...earlier, parts('full', 'typing more')));

  expect(after[0]).toBe(before[0]);
  expect(after[1]).toBe(before[1]);
  expect(after[2]).not.toBe(before[2]);
  expect(after[2]!.content[0]).toBe(before[2]!.content[0]);
  expect(after[2]!.content[1]).toMatchObject({ toolCallId: 't2', result: 'full' });
  expect(after[2]!.content[2]).toMatchObject({ text: 'typing more' });
});
