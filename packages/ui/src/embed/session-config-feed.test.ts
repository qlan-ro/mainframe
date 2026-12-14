import { expect, it, vi } from 'vitest';
import type { SessionConfigOption } from '@qlan-ro/mainframe-types';
import { SessionConfigStore } from '@qlan-ro/mainframe-client-core/sessions/session-config';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { sessionConfigFeed } from './session-config-feed';

const stores = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/lib/daemon/acp-clients', () => ({
  getAcpFacadeClient: (adapterId: string) => ({ config: stores.get(adapterId) }),
}));

const fast = (on: boolean): SessionConfigOption => ({
  type: 'boolean',
  configId: 'fast',
  name: 'Fast',
  currentValue: on,
});

function controller(chatId: string) {
  const state = { chatId, chatConfig: { adapterId: 'claude' } };
  return { state, getState: () => state as unknown as ReturnType<AcpChatController['getState']> };
}

it('posts the open chat’s list once its session is set up, each replacement, and its loss', () => {
  const store = new SessionConfigStore(() => () => {});
  stores.set('claude', store);
  const chat = controller('first');
  const post = vi.fn();
  const feed = sessionConfigFeed(chat, post);
  feed.sync();
  expect(post).not.toHaveBeenCalled();

  store.replace('first', [fast(false)]);
  store.replace('second', [fast(true)]);
  store.replace('first', [fast(true)]);
  store.forget('first');
  chat.state.chatId = 'second';
  feed.sync();
  feed.stop();
  store.replace('second', []);

  expect(post.mock.calls.map(([event]) => [event.chatId, event.configOptions?.[0]?.currentValue ?? null])).toEqual([
    ['first', false],
    ['first', true],
    ['first', null],
    ['second', true],
  ]);
  expect(post.mock.calls[0]![0].adapterId).toBe('claude');
});
