/** An idle chat the daemon unloaded (#178) is released only once no part of the screen reads it. */
import { expect, it } from 'vitest';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import type { DaemonWsClient } from '../../../../lib/daemon/ws-client';
import { createOffloadRelease } from '../offload-release';

interface Screen {
  /** Thread items as `id` or `id=remoteId`. */
  items?: string[];
  main?: string;
  tabs?: string[];
}

function mount(screen: Screen) {
  let handler: ((event: DaemonEvent) => void) | undefined;
  const calls: string[] = [];
  const ws = {
    onEvent: (next: typeof handler) => {
      handler = next;
      return () => (handler = undefined);
    },
  } as unknown as DaemonWsClient;
  const release = createOffloadRelease(ws, {
    getThreadItems: () =>
      (screen.items ?? []).map((item) => ({ id: item.split('=')[0]!, remoteId: item.split('=')[1] })),
    getMainThreadId: () => screen.main ?? null,
    getTabChats: () => new Set(screen.tabs),
    detachItem: (id) => calls.push(`detach:${id}`),
    disposeController: (id) => calls.push(`dispose:${id}`),
    markForStash: (id) => calls.push(`stash:${id}`),
    getParentOfSideChat: (id) => (id === 'side-1' ? 'parent-1' : undefined),
  });
  return {
    release,
    emit: (type: string, chatId: string) => handler?.({ type, chatId } as DaemonEvent),
    show: (next: Screen) => {
      screen = next;
      release.recheck();
    },
    take: () => calls.splice(0),
  };
}

const ALIASED = ['__LOCALID_a=chat-9', 'chat-9'];
const ALIASED_RELEASE = ['stash:__LOCALID_a', 'stash:chat-9', 'detach:__LOCALID_a', 'detach:chat-9', 'dispose:chat-9'];

it.each<[string, string, Screen, string[]]>([
  ['its own item only', 'chat-1', { items: ['chat-1', 'chat-2'] }, ['stash:chat-1', 'detach:chat-1', 'dispose:chat-1']],
  ['both items of a session created this run', 'chat-9', { items: ALIASED, main: 'chat-1' }, ALIASED_RELEASE],
  ['the controller of a chat no list holds', 'ghost', {}, ['dispose:ghost']],
  ['a side chat whose parent is off screen', 'side-1', { items: ['parent-1'], main: 'chat-1' }, ['dispose:side-1']],
])('off screen, releases %s: every item detaches before the one dispose', (_what, chatId, screen, released) => {
  const { emit, take, show } = mount(screen);
  emit('chat.offloaded', chatId);
  expect(take()).toEqual(released);
  show(screen);
  expect(take()).toEqual([]);
});

it.each<[string, string, Screen, string[]]>([
  [
    'the conversation',
    'chat-9',
    { items: ['chat-9'], main: 'chat-9' },
    ['stash:chat-9', 'detach:chat-9', 'dispose:chat-9'],
  ],
  ['the conversation, by its other item', 'chat-9', { items: ALIASED, main: 'chat-9' }, ALIASED_RELEASE],
  [
    'in a workspace tab',
    'chat-9',
    { items: ['chat-9'], tabs: ['chat-9'] },
    ['stash:chat-9', 'detach:chat-9', 'dispose:chat-9'],
  ],
  ['a side chat in its own tab', 'side-1', { items: ['chat-9'], tabs: ['side-1'] }, ['dispose:side-1']],
  ['a side chat beside its parent', 'side-1', { items: ['parent-1'], main: 'parent-1' }, ['dispose:side-1']],
])('waits while the chat is %s, and releases it once that leaves', (_what, chatId, screen, released) => {
  const { emit, take, show } = mount(screen);
  emit('chat.offloaded', chatId);
  show(screen);
  expect(take()).toEqual([]);
  show({ items: screen.items, main: 'chat-other' });
  expect(take()).toEqual(released);
});

it('forgets a waiting chat whose CLI respawned, until it is offloaded again', () => {
  const onScreen = { items: ['chat-9'], main: 'chat-9' };
  const away = { items: ['chat-9'], main: 'chat-other' };
  const { emit, take, show } = mount(onScreen);
  emit('chat.offloaded', 'chat-9');
  emit('process.started', 'chat-9');
  show(away);
  expect(take()).toEqual([]);

  show(onScreen);
  emit('chat.offloaded', 'chat-9');
  show(away);
  expect(take()).toEqual(['stash:chat-9', 'detach:chat-9', 'dispose:chat-9']);
});

it('ignores other events, and every event once disposed', () => {
  const { release, emit, take } = mount({ items: ['chat-1'] });
  emit('chat.ended', 'chat-1');
  release.dispose();
  emit('chat.offloaded', 'chat-1');
  expect(take()).toEqual([]);
});
