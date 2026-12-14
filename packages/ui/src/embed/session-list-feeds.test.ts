import { expect, it, vi } from 'vitest';
import { SessionCommandStore } from '@qlan-ro/mainframe-client-core/sessions/session-commands';
import { SessionConfigStore } from '@qlan-ro/mainframe-client-core/sessions/session-config';
import type { SessionListStore } from '@qlan-ro/mainframe-client-core/sessions/session-list-store';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { sessionCommandsFeed, sessionConfigFeed } from './session-list-feeds';

const stores = vi.hoisted(() => ({ commands: new Map<string, unknown>(), config: new Map<string, unknown>() }));
vi.mock('@/lib/daemon/acp-clients', () => ({
  getAcpFacadeClient: (adapterId: string) => ({
    commands: stores.commands.get(adapterId),
    config: stores.config.get(adapterId),
  }),
}));

const review = {
  type: 'command',
  name: 'review',
  description: 'Review',
  _meta: { '_mainframe.dev': { source: 'skill' } },
};
const compact = { type: 'command', name: 'compact', description: 'Compact' };
const fast = (on: boolean) => ({ type: 'boolean', configId: 'fast', name: 'Fast', currentValue: on });

function controller(chatId: string) {
  const state = { chatId, chatConfig: { adapterId: 'claude' } };
  return { state, getState: () => state as unknown as ReturnType<AcpChatController['getState']> };
}

type Posted = {
  chatId: string;
  commands?: { name: string }[] | null;
  configOptions?: { currentValue: unknown }[] | null;
};

it.each([
  {
    kind: 'commands' as const,
    feed: sessionCommandsFeed,
    store: (): SessionListStore<unknown> => new SessionCommandStore(() => () => {}),
    lists: { first: [review], replaced: [review, compact], second: [compact] },
    read: (event: Posted) => event.commands?.map(({ name }) => name) ?? null,
    posted: [['review'], ['review', 'compact'], [], null, ['compact']],
    firstEvent: {
      type: 'commands',
      chatId: 'first',
      commands: [{ name: 'review', description: 'Review', origin: { source: 'skill' } }],
    },
  },
  {
    kind: 'config' as const,
    feed: sessionConfigFeed,
    store: (): SessionListStore<unknown> => new SessionConfigStore(() => () => {}),
    lists: { first: [fast(false)], replaced: [fast(true)], second: [fast(true)] },
    read: (event: Posted) => event.configOptions?.map(({ currentValue }) => currentValue) ?? null,
    posted: [[false], [true], [], null, [true]],
    firstEvent: { type: 'config', chatId: 'first', adapterId: 'claude', configOptions: [fast(false)] },
  },
])(
  "posts the open chat's $kind once set up, each replacement, an empty list, its loss and a chat switch",
  ({ kind, feed: start, store: create, lists, read, posted, firstEvent }) => {
    const store = create();
    stores[kind].set('claude', store);
    const chat = controller('first');
    const post = vi.fn();
    const feed = start(chat, post);
    feed.sync();
    expect(post).not.toHaveBeenCalled();

    store.replace('first', lists.first);
    store.replace('second', lists.second);
    store.replace('first', lists.replaced);
    store.replace('first', []);
    store.forget('first');
    chat.state.chatId = 'second';
    feed.sync();
    feed.stop();
    store.replace('second', []);

    expect(post.mock.calls.map(([event]) => read(event))).toEqual(posted);
    expect(post.mock.calls.map(([event]) => event.chatId)).toEqual(['first', 'first', 'first', 'first', 'second']);
    expect(post.mock.calls[0]![0]).toEqual(firstEvent);
  },
);
