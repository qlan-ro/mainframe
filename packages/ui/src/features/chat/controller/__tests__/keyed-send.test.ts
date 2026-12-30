import { expect, it, vi } from 'vitest';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import type { PromptOutcome } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { reduceChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-reducer';
import type { ChatActionHost } from '../chat-actions';
import { sendKeyed } from '../keyed-send';

function setup(sendPrompt: ChatActionHost['sendPrompt']) {
  let state = createChatThreadState('chat-1');
  const settled = vi.fn();
  const host = {
    getDaemonId: () => 'chat-1',
    getState: () => state,
    dispatch: (event) => void (state = reduceChatThreadState(state, event)),
    load: async () => {},
    sendPrompt: vi.fn(sendPrompt),
    beginSend: () => ({ live: () => true, revision: 1 }),
    settleAnswered: settled,
    showsQueue: () => true,
    sendInserted: vi.fn(),
    announceUserSend: vi.fn(),
  } as Partial<ChatActionHost> as ChatActionHost;
  return { host, settled, bubbles: () => Object.values(state.pendingUserMessages) };
}

const answers = (outcome: PromptOutcome) => async (_t: string, _m: object, key: string) => ({
  key,
  outcome: Promise.resolve(outcome),
});

it('sends under the caller’s key and shows the message at once', async () => {
  let answer!: (outcome: PromptOutcome) => void;
  const { host, bubbles } = setup(async (_text, _meta, key) => ({ key, outcome: new Promise((r) => (answer = r)) }));
  const submission = await sendKeyed(host, 'Run the tests', 'voice-1');
  expect(host.sendPrompt).toHaveBeenCalledWith('Run the tests', {}, 'voice-1', expect.any(Function));
  expect(bubbles()).toMatchObject([{ text: 'Run the tests', idempotencyKey: 'voice-1', status: 'pending' }]);
  answer({ kind: 'inserted', messageId: 'm1' });
  await expect(submission.outcome).resolves.toMatchObject({ kind: 'inserted' });
  expect(host.sendInserted).toHaveBeenCalledWith('m1', bubbles()[0]!.clientId, false);
});

it.each<[string, ChatActionHost['sendPrompt'], PromptOutcome['kind']]>([
  ['refused', answers({ kind: 'refused', error: new Error('no') }), 'refused'],
  ['left without an answer', answers({ kind: 'uncertain', error: new Error('lost') }), 'uncertain'],
  ['stopped', answers({ kind: 'withdrawn', reason: 'session_cancel', error: new Error('stop') }), 'withdrawn'],
  ['never written', () => Promise.reject(new NotSentError('offline')), 'refused'],
])('leaves a message that was %s to the caller, with nothing to retry in the chat', async (_name, send, kind) => {
  const { host, bubbles, settled } = setup(send);
  const { outcome } = await sendKeyed(host, 'Run the tests', 'voice-1');
  expect((await outcome).kind).toBe(kind);
  expect(bubbles()).toEqual([]);
  expect(settled).toHaveBeenCalledWith(expect.anything(), kind === 'uncertain');
});
