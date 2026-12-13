import { expect, it, vi } from 'vitest';
import { SessionCommandStore } from '@qlan-ro/mainframe-client-core/sessions/session-commands';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { sessionCommandsFeed } from './session-commands-feed';

const stores = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/lib/daemon/acp-clients', () => ({
  getAcpFacadeClient: (adapterId: string) => ({ commands: stores.get(adapterId) }),
}));

const review = {
  type: 'command',
  name: 'review',
  description: 'Review',
  _meta: { '_mainframe.dev': { source: 'skill' } },
};
const compact = { type: 'command', name: 'compact', description: 'Compact' };

function controller(chatId: string) {
  const state = { chatId, chatConfig: { adapterId: 'claude' } };
  return { state, getState: () => state as unknown as ReturnType<AcpChatController['getState']> };
}

it("posts the open chat's list once its session is set up, then each replacement and chat switch", () => {
  const store = new SessionCommandStore(() => () => {});
  stores.set('claude', store);
  const chat = controller('first');
  const post = vi.fn();
  const feed = sessionCommandsFeed(chat, post);
  feed.sync();
  expect(post).not.toHaveBeenCalled();

  store.replace('first', [review]);
  store.replace('second', [compact]);
  feed.sync();
  store.replace('first', [review, compact]);
  chat.state.chatId = 'second';
  feed.sync();
  feed.stop();
  store.replace('second', []);

  expect(
    post.mock.calls.map(([event]) => [event.chatId, event.commands.map(({ name }: { name: string }) => name)]),
  ).toEqual([
    ['first', ['review']],
    ['first', ['review', 'compact']],
    ['second', ['compact']],
  ]);
  expect(post.mock.calls[0]![0].commands[0]).toEqual({
    name: 'review',
    description: 'Review',
    origin: { source: 'skill' },
  });
});
