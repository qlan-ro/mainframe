/** The phone's find bar is native: commands come in through the bridge and the find state goes back out. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';

const f = vi.hoisted(() => ({ canSearch: true, post: vi.fn() }));
vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtras: () => ({ state: { chatId: 'garden' }, canSearchHistory: f.canSearch }),
  useChatExtrasSelector: () => undefined,
}));
vi.mock('@/features/chat/find/DaemonFind', () => ({ DaemonFind: () => null }));
vi.mock('./native-bridge', () => ({ post: f.post }));
import { EmbedFind, applyFindCommand } from './EmbedFind';

const command = (action: 'query' | 'next' | 'prev' | 'close', query?: string, current?: number) =>
  act(() => applyFindCommand({ version: 1, type: 'find', chatId: 'garden', action, query, current }));
const lastState = () => f.post.mock.lastCall?.[0];

beforeEach(() => {
  f.canSearch = true;
  useFindInChatStore.setState(useFindInChatStore.getInitialState());
});
afterEach(() => f.post.mockReset());

it('opens find from the native bar, steps through matches and reports the position', () => {
  render(<EmbedFind chatId="garden" />);
  expect(lastState()).toEqual({
    type: 'find-state',
    chatId: 'garden',
    available: true,
    open: false,
    query: '',
    current: 0,
    total: 0,
    loading: false,
    truncated: false,
    listing: false,
  });

  command('query', 'lantern');
  expect(lastState()).toMatchObject({ open: true, query: 'lantern', loading: true, total: 0 });
  const match = (itemId: string) => ({ messageId: itemId, itemId, partIndex: 0, charStart: -1, charEnd: -1 });
  act(() =>
    useFindInChatStore.setState({ matches: [match('a'), match('b')], serverTotal: 5, activeIndex: 1, truncated: true }),
  );
  expect(lastState()).toMatchObject({ current: 5, total: 5, truncated: true, loading: false });

  command('prev');
  expect(lastState()).toMatchObject({ current: 4, total: 5 });
  command('next');
  expect(lastState()).toMatchObject({ current: 5 });

  command('close');
  expect(lastState()).toMatchObject({ open: false, query: '', total: 0 });
});

it('lists the matches while the person types, until they choose or step', () => {
  render(<EmbedFind chatId="garden" />);
  const found = (itemId: string) => ({
    messageId: itemId,
    partIndex: 0,
    charStart: -1,
    charEnd: -1,
    snippet: `a lantern by ${itemId}`,
    snippetAt: 2,
    role: 'user' as const,
  });
  command('query', 'lantern');
  act(() => useFindInChatStore.setState({ matches: [found('the gate'), found('the pond')], activeIndex: 1 }));
  expect(lastState()).toMatchObject({ listing: true });

  fireEvent.click(screen.getByRole('button', { name: /the gate/ }));
  expect(useFindInChatStore.getState()).toMatchObject({ activeIndex: 0, navigation: 1, isOpen: true });
  expect(screen.queryByRole('group', { name: 'Matches' })).toBeNull();
  expect(lastState()).toMatchObject({ listing: false, open: true });

  command('query', 'lantern');
  expect(screen.getByRole('button', { name: /the pond/ })).toBeInTheDocument();
  command('next');
  expect(screen.queryByRole('group', { name: 'Matches' })).toBeNull();
});

it('keeps the query and the stepped match when the native bar repeats it', () => {
  render(<EmbedFind chatId="garden" />);
  command('query', 'lantern');
  act(() => useFindInChatStore.setState({ matches: [{ messageId: 'a', partIndex: 0, charStart: 0, charEnd: 1 }] }));
  command('query', 'lantern');
  expect(useFindInChatStore.getState().matches).toHaveLength(1);
});

it('holds the position a replayed query asks for until its search answers, and only for a replay', () => {
  render(<EmbedFind chatId="garden" />);
  command('query', 'apples', 1);
  expect(useFindInChatStore.getState()).toMatchObject({ isOpen: true, query: 'apples', pendingPosition: 1 });
  command('query', 'apples pie');
  expect(useFindInChatStore.getState()).toMatchObject({ query: 'apples pie', pendingPosition: null });
});

it('says find is unavailable when the daemon cannot search the whole history', () => {
  f.canSearch = false;
  render(<EmbedFind chatId="garden" />);
  expect(lastState()).toMatchObject({ available: false });
});

it('closes find when the chat goes away', () => {
  const view = render(<EmbedFind chatId="garden" />);
  command('query', 'lantern');
  view.unmount();
  expect(useFindInChatStore.getState()).toMatchObject({ isOpen: false, query: '' });
});
