import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFindInChatStore } from '../find-in-chat-store';
import { useUiPrefs } from '@/store/ui-prefs';
import type { HistorySearchResult } from '@qlan-ro/mainframe-types';

const f = vi.hoisted(() => ({ messages: [] as object[], load: vi.fn(), search: vi.fn(), canSearch: true }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: unknown) => unknown) => select({ thread: { messages: f.messages } }),
}));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtras: () => ({
    state: { chatId: 'chat' },
    canSearchHistory: f.canSearch,
    searchHistory: f.search,
    loadEarlier: f.load,
  }),
}));
vi.mock('@/features/session-panel/activity-source', () => ({ ACTIVITY_JUMP_EVENT: 'jump' }));
import { DaemonFind } from '../DaemonFind';
import { FindBar } from '../FindBar';

function mountInColumn(viewport: HTMLElement) {
  const column = document.createElement('div');
  column.dataset.chatColumn = '';
  column.append(viewport);
  document.body.append(column);
}

function result(id: string, total = 1): HistorySearchResult {
  return { total, matches: [{ containerId: id, itemId: id, occurrence: 0 }] };
}

beforeEach(() => {
  f.search.mockReset().mockResolvedValue(result('old', 57));
  f.load.mockReset();
  f.messages = [{ id: 'tail' }];
  useFindInChatStore.setState({
    isOpen: true,
    query: 'needle',
    matches: [],
    activeIndex: 0,
    daemon: false,
    serverTotal: null,
    loading: false,
    error: null,
    navigation: 0,
  });
});
afterEach(() => {
  useUiPrefs.setState({ transcriptScroller: 'virtualized' });
  f.canSearch = true;
  document.querySelector('[data-chat-column]')?.remove();
});

describe('whole-transcript find', () => {
  it('shows the exact total without loading on typing, then loads once when stepping', async () => {
    const view = render(
      <>
        <FindBar />
        <DaemonFind />
      </>,
    );
    await waitFor(() => expect(useFindInChatStore.getState().serverTotal).toBe(57));
    expect(view.getByText('57/57')).toBeTruthy();
    expect(f.load).not.toHaveBeenCalled();
    f.load.mockImplementation(async () => {
      const thread = document.createElement('div');
      thread.dataset.mfChatThread = '';
      thread.dataset.mfChatId = 'chat';
      thread.innerHTML = '<div data-message-id="old" data-search-item-id="old"><div data-text-part>needle</div></div>';
      thread.querySelector('div')!.scrollIntoView = vi.fn();
      mountInColumn(thread);
      return true;
    });
    fireEvent.click(view.getByTestId('thread-find-next'));
    await waitFor(() => expect(f.load).toHaveBeenCalledWith('old'));
    await waitFor(() => expect(useFindInChatStore.getState().loading).toBe(false));
    expect(f.load).toHaveBeenCalledTimes(1);
  });

  it('discards a reply for an older query when responses arrive out of order', async () => {
    let oldReply!: (value: HistorySearchResult) => void;
    f.search.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          oldReply = resolve;
        }),
    );
    render(<DaemonFind />);
    await waitFor(() => expect(f.search).toHaveBeenCalledTimes(1));
    act(() => useFindInChatStore.getState().setQuery('new query'));
    await waitFor(() => expect(useFindInChatStore.getState().serverTotal).toBe(57));
    await act(async () => oldReply(result('stale', 999)));
    expect(useFindInChatStore.getState().serverTotal).toBe(57);
    expect(useFindInChatStore.getState().matches[0]?.messageId).toBe('old');
  });

  it('refreshes on live edits and skips a page that preserves the held messages', async () => {
    const view = render(<DaemonFind />);
    await waitFor(() => expect(f.search).toHaveBeenCalledTimes(1));
    f.messages = [{ id: 'earlier' }, ...f.messages];
    view.rerender(<DaemonFind />);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(f.search).toHaveBeenCalledTimes(1);
    f.messages = [f.messages[0]!, { id: 'tail', text: 'new token' }];
    view.rerender(<DaemonFind />);
    await waitFor(() => expect(f.search).toHaveBeenCalledTimes(2));
  });
});

it('loads a missing item even when its partial container is already visible', async () => {
  f.messages = [{ id: 'partial' }];
  f.search.mockResolvedValue({
    total: 1,
    matches: [{ containerId: 'partial', itemId: 'earlier-prose', occurrence: 0 }],
  });
  const thread = document.createElement('div');
  thread.dataset.mfChatThread = '';
  thread.dataset.mfChatId = 'chat';
  thread.innerHTML = '<div data-message-id="partial"><div data-text-part>tail</div></div>';
  thread.querySelector('div')!.scrollIntoView = vi.fn();
  mountInColumn(thread);
  f.load.mockResolvedValue(true);
  const view = render(
    <>
      <FindBar />
      <DaemonFind />
    </>,
  );
  await waitFor(() => expect(useFindInChatStore.getState().serverTotal).toBe(1));
  fireEvent.click(view.getByTestId('thread-find-next'));
  await waitFor(() => expect(f.load).toHaveBeenCalledWith('earlier-prose'));
});

describe('on the plain list', () => {
  it('loads a window around an unloaded match and asks for the jump once', async () => {
    useUiPrefs.setState({ transcriptScroller: 'plain' });
    const jumps = vi.fn();
    window.addEventListener('jump', jumps);
    const view = render(
      <>
        <FindBar />
        <DaemonFind />
      </>,
    );
    await waitFor(() => expect(useFindInChatStore.getState().serverTotal).toBe(57));
    f.load.mockImplementation(async () => {
      const thread = document.createElement('div');
      thread.dataset.mfChatThread = '';
      thread.dataset.mfChatId = 'chat';
      thread.innerHTML = '<div data-message-id="old" data-search-item-id="old"><div data-text-part>needle</div></div>';
      thread.querySelector('div')!.scrollIntoView = vi.fn();
      mountInColumn(thread);
      return true;
    });
    fireEvent.click(view.getByTestId('thread-find-next'));
    await waitFor(() => expect(f.load).toHaveBeenCalledWith('old'));
    await waitFor(() => expect(useFindInChatStore.getState().loading).toBe(false));
    window.removeEventListener('jump', jumps);
    expect(jumps).toHaveBeenCalledTimes(1);
  });

  it('has no in-page find to fall back on: a daemon without search says so', async () => {
    useUiPrefs.setState({ transcriptScroller: 'plain' });
    f.canSearch = false;
    const view = render(
      <>
        <FindBar />
        <DaemonFind />
      </>,
    );
    await waitFor(() => expect(view.getByRole('alert')).toHaveTextContent('Search needs a newer daemon'));
    expect(f.search).not.toHaveBeenCalled();
  });
});
