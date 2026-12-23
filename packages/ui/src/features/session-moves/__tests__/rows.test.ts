import { describe, expect, it } from 'vitest';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { moveSource } from '../rows';

const chat = {
  id: 'c1',
  projectId: 'p1',
  adapterId: 'claude',
  title: 'Fix',
  status: 'active',
  temporary: false,
  noProject: false,
};
const messages = [
  { id: 'u1', role: 'user', content: 'Fix the build' },
  { id: 'a1', role: 'assistant', content: 'Done.' },
];
const base = {
  chatConfig: chat,
  messages,
  runState: { type: 'idle' },
  loadState: { type: 'ready' },
  historyWindow: { hasMore: false, loading: false },
  windowMessages: null,
};
const state = (over: Record<string, unknown> = {}) => ({ ...base, ...over }) as unknown as ChatThreadState;

describe('moveSource', () => {
  it('lets a fork or a delegated chat go like any other', () => {
    expect(moveSource(state({ chatConfig: { ...chat, parentChatId: 'p' } }), 'c1').rows).toHaveLength(2);
  });

  it('copies the whole completed conversation as role, text and complete only', () => {
    expect(moveSource(state(), 'c1')).toEqual({
      chatId: 'c1',
      localId: 'p1',
      adapterId: 'claude',
      title: 'Fix',
      rows: [
        { role: 'user', text: 'Fix the build', complete: true },
        { role: 'assistant', text: 'Done.', complete: true },
      ],
    });
  });

  it.each([
    ['a busy session', state({ runState: { type: 'running' } }), 'idle'],
    [
      'an unanswered last message',
      state({ messages: [...messages, { id: 'u2', role: 'user', content: 'More' }] }),
      'finish',
    ],
    ['a shortened history', state({ historyWindow: { hasMore: true, loading: false } }), 'earlier messages'],
    ['a windowed view', state({ windowMessages: [] }), 'latest reply'],
    ['a scratch session', state({ chatConfig: { ...chat, temporary: true } }), 'in a project'],
  ])('refuses %s', (_, s, reason) => {
    expect(() => moveSource(s, 'c1')).toThrow(reason);
  });
});

it.each(['error', 'cancelled'])('does not present a partial %s as a finished answer', (reason) => {
  const partial = { ...messages[1], status: { type: 'incomplete', reason } };
  expect(() => moveSource(state({ messages: [messages[0], partial] }), 'c1')).toThrow(/didn’t finish/);
});

it('can move an idle turn whose entire completed answer is a tool result', () => {
  const output = {
    role: 'assistant',
    content: [{ type: 'tool-call', toolName: 'Read', result: 'story' }],
    status: { type: 'complete', reason: 'stop' },
  };
  expect(moveSource(state({ messages: [messages[0], output] }), 'c1').rows[1]).toEqual({
    role: 'tool',
    text: 'Read\nstory',
    complete: true,
  });
});

it('keeps the session list title when a new chat has no title in its controller yet', () => {
  const view = state({ chatConfig: { ...chat, title: undefined } });
  expect(moveSource(view, 'c1', 'Proof the print invitation').title).toBe('Proof the print invitation');
});
