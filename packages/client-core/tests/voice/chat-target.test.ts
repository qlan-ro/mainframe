import { describe, expect, it } from 'vitest';
import type { PromptOutcome } from '../../src/controller/acp-prompt-submissions';
import { createChatThreadState } from '../../src/controller/chat-thread-state';
import { NotSentError } from '../../src/not-sent-error';
import type { TranscriptMessageLike, TranscriptPart } from '../../src/transcript/view-model/transcript-message';
import { AGENT_ERROR, createChatVoiceTarget, voiceChatState, type VoiceChatState } from '../../src/voice/chat-target';
import type { TargetEvent, VoiceReply } from '../../src/voice/ports';

const text = (value: string, extra: object = {}) => ({ type: 'text', text: value, ...extra }) as TranscriptPart;
const user = (id: string, value: string): TranscriptMessageLike => ({ role: 'user', id, content: [text(value)] });
const agent = (id: string, ...content: TranscriptPart[]): TranscriptMessageLike => ({ role: 'assistant', id, content });

const repliesOf = (events: TargetEvent[]): VoiceReply[] =>
  events.flatMap((event) => (event.type === 'reply' ? [event.reply] : []));

function chat(initial: Partial<VoiceChatState> = {}) {
  let state: VoiceChatState = { messages: [], running: false, waiting: false, ...initial };
  let outcome: PromptOutcome | Error = { kind: 'inserted', messageId: 'u1' };
  let events: TargetEvent[] = [];
  const listeners = new Set<() => void>();
  const target = createChatVoiceTarget({
    chatId: 'c1',
    submit: async (_, key) => {
      if (outcome instanceof Error) throw outcome;
      return { key, outcome: Promise.resolve(outcome) };
    },
    stop: async () => {},
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  });
  target.follow((event) => events.push(event));
  return {
    target,
    answer: (next: PromptOutcome | Error) => void (outcome = next),
    /** Changes the chat and returns what the target reported for it. */
    show(next: Partial<VoiceChatState>) {
      events = [];
      state = { ...state, ...next };
      listeners.forEach((listener) => listener());
      return events;
    },
    replies: () => repliesOf(events),
  };
}

describe('the chat target', () => {
  it('reports only prose after a voice message', async () => {
    const old = [user('u0', 'typed'), agent('a0', text('Old answer.'))];
    const { target, show, replies } = chat({ messages: old });
    expect(replies()).toEqual([]);
    await target.send('hi', 'k1');
    const tool = { type: 'tool-call', toolCallId: 't', toolName: 'Read', args: {}, result: 'FILE CONTENTS' } as const;
    const thinking = { type: 'reasoning', text: 'PRIVATE THOUGHT' } as const;
    const events = show({
      messages: [...old, user('u1', 'hi'), agent('a1', thinking, text('Looking.'), tool, text('Done.'))],
    });
    expect(repliesOf(events)).toEqual([
      { id: 'a1#1', sentKey: 'k1', text: 'Looking.', done: true },
      { id: 'a1#3', sentKey: 'k1', text: 'Done.', done: true },
    ]);
    expect(events).toContainEqual({ type: 'activity', running: false, steps: 1 });
    expect(JSON.stringify(events)).not.toMatch(/FILE CONTENTS|PRIVATE THOUGHT|Old answer/);
  });

  it('calls a part done when it stopped streaming or something follows it', async () => {
    const { target, show } = chat();
    await target.send('hi', 'k1');
    const at = (...parts: TranscriptPart[]) =>
      repliesOf(show({ running: true, messages: [user('u1', 'hi'), agent('a1', ...parts)] })).map(({ done }) => done);
    expect(at(text('One'))).toEqual([false]);
    expect(at(text('One'), text('Two'))).toEqual([true, false]);
    expect(at(text('One', { status: { type: 'complete' } }))).toEqual([true]);
    expect(at(text('One', { status: { type: 'running' } }))).toEqual([false]);
  });

  it('reports a reply that was on screen before the send was answered', async () => {
    const { target, show, replies } = chat();
    show({ messages: [user('u1', 'hi'), agent('a1', text('Fast.'))] });
    expect(replies()).toEqual([]);
    await target.send('hi', 'k1');
    expect(replies().map(({ text: said }) => said)).toEqual(['Fast.']);
  });

  it('leaves the answer to a typed message unread, but not one to a message Mainframe wrote', async () => {
    const { target, show } = chat();
    await target.send('hi', 'k1');
    const result = '<mainframe-task-result task="t1" chat="c2" status="completed">\nok\n</mainframe-task-result>';
    const messages = [
      user('u1', 'hi'),
      agent('a1', text('Started.')),
      user('u2', result),
      agent('a2', text('It finished.')),
      user('u3', 'typed'),
      agent('a3', text('Typed answer.')),
    ];
    expect(repliesOf(show({ messages })).map(({ text: said }) => said)).toEqual(['Started.', 'It finished.']);
  });

  it('reads the answer to a message the chat sent itself, not to an earlier one with the same words', async () => {
    const image = { type: 'image', image: 'data:image/png;base64,QQ==' } as const;
    const old = [user('u0', 'And this?'), agent('a0', text('Old answer.'))];
    const { target, show } = chat({ messages: old });
    const said = (...later: TranscriptMessageLike[]) =>
      repliesOf(show({ messages: [...old, ...later] })).map(({ sentKey, text: words }) => [sentKey, words]);
    target.expectReply!('And\nthis? ', 'photo');
    target.expectReply!('', 'photo alone');
    expect(said()).toEqual([]);
    const photo: TranscriptMessageLike = { role: 'user', id: 'u2', content: [image, text('And this?')] };
    const alone: TranscriptMessageLike = { role: 'user', id: 'u3', content: [image] };
    expect(
      said(
        user('u1', 'typed elsewhere'),
        agent('a1', text('Typed answer.')),
        photo,
        agent('a2', text('A fern.')),
        alone,
        agent('a3', text('A basil.')),
        user('u4', 'And this?'),
        agent('a4', text('Asked elsewhere.')),
      ),
    ).toEqual([
      ['photo', 'A fern.'],
      ['photo alone', 'A basil.'],
    ]);
  });

  it('goes on reading after a steer in the middle of a turn', async () => {
    const { target, show } = chat();
    await target.send('hi', 'k1');
    const begun = [user('u1', 'hi'), agent('a1', text('Started.'))];
    show({ running: true, messages: begun });
    target.expectReply!('Skip the tests', 'steer');
    const events = show({ messages: [...begun, user('u2', 'Skip the tests'), agent('a2', text('Skipped.'))] });
    expect(repliesOf(events).map(({ sentKey, text: words }) => [sentKey, words])).toEqual([
      ['k1', 'Started.'],
      ['steer', 'Skipped.'],
    ]);
  });

  it('replaces an error with a fixed sentence', async () => {
    const { target, show } = chat();
    await target.send('hi', 'k1');
    const failed: TranscriptMessageLike = {
      ...agent('a1', text('401 token=abc')),
      metadata: { custom: { mainframe: { errorText: '401 token=abc' } } },
    };
    expect(repliesOf(show({ messages: [user('u1', 'hi'), failed] })).map(({ text: said }) => said)).toEqual([
      AGENT_ERROR,
    ]);
  });

  it.each<[PromptOutcome | Error, object]>([
    [{ kind: 'inserted', messageId: 'u1' }, { kind: 'sent' }],
    [{ kind: 'refused', error: null }, { kind: 'returned' }],
    [{ kind: 'uncertain', error: null }, { kind: 'uncertain' }],
    [{ kind: 'withdrawn', reason: 'removed', error: null }, { kind: 'dropped' }],
    [
      {
        kind: 'withdrawn',
        reason: 'session_cancel',
        error: null,
        draft: { messageId: 'm', content: 'edited' } as never,
      },
      { kind: 'returned', text: 'edited' },
    ],
    [new NotSentError('offline'), { kind: 'returned' }],
    [new Error('?'), { kind: 'uncertain' }],
  ])('maps an outcome', async (outcome, result) => {
    const { target, answer } = chat();
    answer(outcome);
    expect(await target.send('hi', 'k1')).toEqual(result);
  });

  it.each<[string, PromptOutcome | Error]>([
    ['does not go out', new NotSentError('offline')],
    ['is refused', { kind: 'refused', error: null } as unknown as PromptOutcome],
  ])('never gives back words that may have arrived when the second try %s', async (_, second) => {
    const { target, answer } = chat();
    answer({ kind: 'uncertain', error: null });
    await target.send('hi', 'k1');
    answer(second);
    expect(await target.send('hi', 'k1')).toEqual({ kind: 'uncertain' });
    expect(await target.send('new words', 'k2')).toEqual({ kind: 'returned' });
  });

  it('reads a thread state', () => {
    const state = createChatThreadState('c1');
    expect(voiceChatState(state)).toEqual({ messages: [], running: false, waiting: false });
    const waiting = { ...state.interactions, permissions: { r1: {} as never } };
    expect(voiceChatState({ ...state, runState: { type: 'running' }, interactions: waiting })).toMatchObject({
      running: true,
      waiting: true,
    });
    const messages = [user('u1', 'hi'), agent('a1', text('Done.'))];
    // What the daemon answers a send of `u1` with: `user_message_id` in mainframe-acp.
    expect(voiceChatState({ ...state, messages }).messages.map(({ id }) => id)).toEqual(['message:0:top:u1', 'a1']);
  });
});
