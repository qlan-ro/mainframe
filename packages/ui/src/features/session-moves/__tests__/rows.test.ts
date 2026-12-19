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
    ['a child session', state({ chatConfig: { ...chat, parentChatId: 'p' } }), 'ordinary'],
    ['a scratch session', state({ chatConfig: { ...chat, temporary: true } }), 'ordinary'],
  ])('refuses %s', (_, s, reason) => {
    expect(() => moveSource(s, 'c1')).toThrow(reason);
  });
});
