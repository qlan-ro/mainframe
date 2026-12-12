/** The run in progress: where it began, when, and the transient states (retry, compaction) that end with it. */
import { describe, expect, it } from 'vitest';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import type { TranscriptMessageLike } from '../../src/transcript/view-model/transcript-message';
import type { ChatStateEvent, ChatThreadState } from '../../src/controller/chat-thread-state';
import { createChatThreadState, reduceChatThreadState } from '../../src/controller/chat-thread-state';
import { clearsRetryStatus } from '../../src/controller/retry-status-events';

const fresh = createChatThreadState('c');
const ready: ChatThreadState = { ...fresh, loadState: { type: 'ready' } };
const reduce = (events: readonly ChatStateEvent[], from = ready) => events.reduce(reduceChatThreadState, from);

const transcript = (...ids: string[]): ChatStateEvent => ({
  type: 'transcript.updated',
  messages: ids.map((id): TranscriptMessageLike => ({ id, role: id[0] === 'u' ? 'user' : 'assistant', content: id })),
});
const START = { type: 'run.started' } as const;
const REPLAY = { ...START, replayed: true } as const;
const SEND = { ...START, optimistic: true } as const;
const at = (startedAtMs: number) => ({ ...START, startedAtMs });
const pending = { clientId: 'p', chatId: 'c', text: 'x', createdAt: 1, status: 'pending' } as const;
const QUEUED = { type: 'local.message.queued', pending } as const;
const FAIL = { type: 'local.message.failed', clientId: 'p', error: 'x', stage: 'send' } as const;
const LOADED = transcript('u1', 'a1', 'u2', 'a2');
const TURN_ONE = [at(5), transcript('u1', 'a1')];
const UNSEEN = { confirmed: true };

describe('where the run began', () => {
  it.each<[string, ChatStateEvent[], ChatThreadState['run'], ChatThreadState?]>([
    ['nothing in an empty transcript', [START], { after: null, confirmed: true }],
    ['the last message', [LOADED, START], { after: 'a2', confirmed: true }],
    ['the last message, when the daemon names another start', [...TURN_ONE, at(9)], { after: 'a1', confirmed: true }],
    ['an unknown point of another run, told by a replay', [...TURN_ONE, { ...at(9), replayed: true }], UNSEEN],
    ['an unknown point, told by a replay', [LOADED, REPLAY], UNSEEN],
    ['an unknown point, even once live frames follow', [LOADED, REPLAY, START, at(5), at(5)], UNSEEN],
    ['an unknown point of a transcript not loaded', [LOADED, START], UNSEEN, fresh],
    ['an unknown point of a send confirmed by a replay', [SEND, LOADED, REPLAY], UNSEEN, fresh],
    ['nowhere once it stops', [LOADED, START, { type: 'run.stopped' }], null],
    ['nowhere once it fails', [LOADED, START, { type: 'run.failed', error: 'x' }], null],
    ['nowhere once the transcript is cleared', [LOADED, START, { type: 'transcript.cleared' }], null],
    ['nowhere when the only send telling of it fails', [LOADED, QUEUED, SEND, FAIL], null],
    ['the last message, for a retry after that', [LOADED, QUEUED, SEND, FAIL, SEND], { after: 'a2', confirmed: false }],
  ])('is %s', (_where, events, run, from) => {
    expect(reduce(events, from).run).toEqual(run);
  });

  it('never moves while the run goes: steers, sends, frames, replays, cancelling', () => {
    const begun = reduce([transcript('u1'), SEND, transcript('u1', 'a1'), at(5)]);
    expect(begun.run).toEqual({ after: 'u1', confirmed: true });
    const more = [START, SEND, transcript('u1', 'a1', 'u2'), at(5), { ...at(5), replayed: true }];
    expect(reduce([...more, { type: 'run.cancelling' }, START, REPLAY], begun).run).toBe(begun.run);
  });

  it('a failed send ends the run only when nobody else told of it', () => {
    expect(reduce([LOADED, QUEUED, SEND, FAIL]).runState.type).toBe('error');
    const steered = reduce([LOADED, START, QUEUED, SEND, FAIL]);
    expect(steered.run).toEqual({ after: 'a2', confirmed: true });
    expect(steered.runState.type).toBe('running');
    expect(steered.pendingUserMessages.p).toMatchObject({ status: 'failed' });
  });
});

it('keeps the daemon turn start through repeat starts and cancelling, and drops it at idle', () => {
  const FAILED = { type: 'run.failed', error: 'x' } as const;
  const events = [at(5_000), START, { type: 'run.cancelling' }, { type: 'run.stopped' }, START, FAILED] as const;
  expect([0, 1, 2, 3, 4, 5, 6].map((count) => reduce(events.slice(0, count)).runState)).toStrictEqual([
    { type: 'idle' },
    { type: 'running', startedAtMs: 5_000 },
    { type: 'running', startedAtMs: 5_000 },
    { type: 'cancelling', startedAtMs: 5_000 },
    { type: 'idle' },
    { type: 'running' },
    { type: 'error', error: 'x' },
  ]);
});

describe('transient states of the run', () => {
  const retry = (attempt: number, maxAttempts?: number) => ({ type: 'retry.status', attempt, maxAttempts }) as const;
  const busy = reduce([START, retry(2, 5), { type: 'compact.started' }]);

  it.each<[ChatStateEvent, kept: { retry: boolean; compacting: boolean }]>([
    [START, { retry: true, compacting: true }],
    [{ type: 'retry.cleared' }, { retry: false, compacting: true }],
    [{ type: 'compact.reset' }, { retry: true, compacting: false }],
    [{ type: 'compact.done' }, { retry: true, compacting: false }],
    [{ type: 'run.cancelling' }, { retry: false, compacting: true }],
    [{ type: 'transcript.cleared' }, { retry: false, compacting: true }],
    [{ type: 'run.stopped' }, { retry: false, compacting: false }],
    [
      { type: 'run.failed', error: 'x' },
      { retry: false, compacting: false },
    ],
  ])('%j keeps %j', (event, kept) => {
    const after = reduce([event], busy);
    expect(after.retry).toEqual(kept.retry ? { attempt: 2, maxAttempts: 5 } : null);
    expect(after.compacting).toBe(kept.compacting);
  });

  it('a later retry replaces the status, without a maximum when it has none, and a new turn drops it', () => {
    expect(reduce([retry(1, 5)], busy).retry).toEqual({ attempt: 1, maxAttempts: 5 });
    expect(reduce([retry(3)], busy).retry).toStrictEqual({ attempt: 3 });
    expect(reduce([retry(1), START])).toMatchObject({ retry: null, compacting: false });
  });

  it('returns the same state for a signal that changes nothing', () => {
    expect(reduce([retry(2, 5), { type: 'compact.started' }], busy)).toBe(busy);
    expect(reduce([{ type: 'retry.cleared' }, { type: 'compact.reset' }])).toBe(ready);
  });

  const text = { type: 'text', text: 'hi' };
  const marked = { _meta: { '_mainframe.dev': { retry: { attempt: 2 } } } };
  it.each([
    [true, { sessionUpdate: 'agent_message_chunk', content: text }],
    [true, { sessionUpdate: 'agent_thought_chunk', content: text }],
    [true, { sessionUpdate: 'tool_call_update', toolCallId: 't1' }],
    [true, { sessionUpdate: 'tool_call_content_chunk', toolCallId: 't1' }],
    [true, { sessionUpdate: 'agent_message', content: [text] }],
    [true, { sessionUpdate: 'agent_thought', content: [text] }],
    [true, { sessionUpdate: 'agent_message', content: [text], ...marked }],
    [true, { sessionUpdate: 'state_update', state: 'idle' }],
    [false, { sessionUpdate: 'agent_message', content: [] }],
    [false, { sessionUpdate: 'agent_message', content: null }],
    [false, { sessionUpdate: 'agent_message' }],
    [false, { sessionUpdate: 'agent_message', ...marked }],
    [false, { sessionUpdate: 'agent_thought', content: [], ...marked }],
    [false, { sessionUpdate: 'state_update', state: 'running' }],
    [false, { sessionUpdate: 'state_update', state: 'requires_action' }],
    [false, { sessionUpdate: 'user_message', content: [text] }],
    [false, { sessionUpdate: 'user_message_chunk', content: text }],
    [false, { sessionUpdate: 'usage_update', used: 1, size: 2 }],
  ])('is new content that ends a retry: %s for %j', (clears, update) => {
    expect(clearsRetryStatus(update as SessionUpdate)).toBe(clears);
  });
});

it('keeps the negotiated item streaming through every later event, and changes identity only with it', () => {
  const capability = (on: boolean) => ({ type: 'capabilities.updated', authoritativeItemStreaming: on }) as const;
  expect(fresh.authoritativeItemStreaming).toBe(false);
  expect(reduce([capability(false)], fresh)).toBe(fresh);
  const negotiated = reduce([capability(true)], fresh);
  expect(reduce([capability(true)], negotiated)).toBe(negotiated);
  const later = reduce(
    [
      START,
      { type: 'run.cancelling' },
      transcript('a1'),
      { type: 'history.ready' },
      { type: 'transcript.cleared' },
      { type: 'run.stopped' },
      { type: 'chat.id.adopted', chatId: 'remote' },
    ],
    negotiated,
  );
  expect(later).toMatchObject({ authoritativeItemStreaming: true, chatId: 'remote', messages: [] });
  expect(reduce([capability(false)], later).authoritativeItemStreaming).toBe(false);
});
