// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { DisplayMessage, HistorySearchResult } from '@qlan-ro/mainframe-types';

const searchHistory = vi.fn<(query: string) => Promise<HistorySearchResult>>();
const holdsHistoryItem = vi.fn<(itemId: string) => boolean>();
vi.mock('../../lib/acp/sessions', () => ({ getChatSession: () => ({ searchHistory, holdsHistoryItem }) }));

import { FIND_DEBOUNCE_MS, useChatFind } from '../useChatFind';

const message = (id: string, text = id): DisplayMessage => ({
  id,
  chatId: 'chat',
  type: 'assistant',
  content: [{ type: 'text', text }],
  timestamp: '2026-09-01T10:00:00.000Z',
});
const match = (containerId: string, occurrence = 0) => ({ containerId, itemId: `${containerId}-item`, occurrence });
const result = (ids: string[], total = ids.length, truncated?: boolean): HistorySearchResult => ({
  total,
  matches: ids.map((id) => match(id)),
  ...(truncated ? { truncated } : {}),
});

const held = [message('c'), message('d')];
let loadOlder: ReturnType<typeof vi.fn<(untilItemId?: string) => Promise<boolean>>>;

function setup(messages: DisplayMessage[] = held) {
  return renderHook(({ list }) => useChatFind('chat', list, loadOlder), { initialProps: { list: messages } });
}

/** Opens find, types, lets the debounce elapse and the answer settle. */
async function find(hook: ReturnType<typeof setup>, text: string) {
  act(() => hook.result.current.open());
  act(() => hook.result.current.setQuery(text));
  await act(() => vi.advanceTimersByTimeAsync(FIND_DEBOUNCE_MS));
}

beforeEach(() => {
  vi.useFakeTimers();
  searchHistory.mockReset();
  holdsHistoryItem.mockReset().mockReturnValue(true);
  loadOlder = vi.fn<(untilItemId?: string) => Promise<boolean>>().mockResolvedValue(true);
});
afterEach(() => vi.useRealTimers());

describe('searching', () => {
  it('reports the exact whole-chat count with the newest match active', async () => {
    searchHistory.mockResolvedValue(result(['a', 'c', 'd']));
    const hook = setup();

    await find(hook, 'needle');

    expect(searchHistory).toHaveBeenCalledWith('needle');
    expect(hook.result.current).toMatchObject({ total: 3, position: 3, searching: false });
  });

  it('shows the count of the whole chat when the daemon capped the match list', async () => {
    searchHistory.mockResolvedValue(result(['c', 'd'], 2500, true));
    const hook = setup();

    await find(hook, 'needle');

    expect(hook.result.current).toMatchObject({ total: 2500, truncated: true, position: 2500 });
  });

  it('issues one search for rapid typing', async () => {
    searchHistory.mockResolvedValue(result(['d']));
    const hook = setup();
    act(() => hook.result.current.open());

    for (const text of ['n', 'ne', 'nee']) {
      act(() => hook.result.current.setQuery(text));
      await act(() => vi.advanceTimersByTimeAsync(FIND_DEBOUNCE_MS - 50));
    }
    await act(() => vi.advanceTimersByTimeAsync(FIND_DEBOUNCE_MS));

    expect(searchHistory).toHaveBeenCalledTimes(1);
    expect(searchHistory).toHaveBeenCalledWith('nee');
  });

  it('discards the answer to a superseded query', async () => {
    let answerFirst!: (value: HistorySearchResult) => void;
    searchHistory
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValueOnce(result(['c']));
    const hook = setup();

    await find(hook, 'first');
    act(() => hook.result.current.setQuery('second'));
    await act(() => vi.advanceTimersByTimeAsync(FIND_DEBOUNCE_MS));
    await act(async () => answerFirst(result(['a', 'b', 'c', 'd'])));

    expect(hook.result.current.total).toBe(1);
  });

  it('clears the results for an empty query without searching', async () => {
    searchHistory.mockResolvedValue(result(['c']));
    const hook = setup();
    await find(hook, 'needle');

    act(() => hook.result.current.setQuery('  '));
    await act(() => vi.advanceTimersByTimeAsync(FIND_DEBOUNCE_MS));

    expect(searchHistory).toHaveBeenCalledTimes(1);
    expect(hook.result.current).toMatchObject({ total: 0, position: 0, highlightId: undefined });
  });

  it('reports a failed search', async () => {
    searchHistory.mockRejectedValue(new Error('offline'));
    const hook = setup();

    await find(hook, 'needle');

    expect(hook.result.current).toMatchObject({ failed: true, searching: false });
  });

  it('never loads history while typing, and scrolls to a loaded newest match', async () => {
    searchHistory.mockResolvedValue(result(['a', 'd']));
    const hook = setup();

    await find(hook, 'needle');

    expect(loadOlder).not.toHaveBeenCalled();
    expect(hook.result.current.highlightId).toBe('d');
    expect(hook.result.current.jumpTo).toMatchObject({ id: 'd' });
  });

  it('names the item of the match, so the view can mark and centre it within a turn of many items', async () => {
    searchHistory.mockResolvedValue(result(['c', 'd']));
    const hook = setup();

    await find(hook, 'needle');

    expect(hook.result.current.highlightItemId).toBe('d-item');
    expect(hook.result.current.jumpTo).toMatchObject({ id: 'd', itemId: 'd-item' });

    await act(async () => hook.result.current.previous());
    expect(hook.result.current.highlightItemId).toBe('c-item');
    expect(hook.result.current.jumpTo).toMatchObject({ id: 'c', itemId: 'c-item' });

    act(() => hook.result.current.close());
    expect(hook.result.current.highlightItemId).toBeUndefined();
  });

  it('does not reveal a newest match whose turn is shown but whose item is not loaded', async () => {
    searchHistory.mockResolvedValue(result(['d']));
    holdsHistoryItem.mockReturnValue(false);
    const hook = setup();

    await find(hook, 'needle');

    expect(loadOlder).not.toHaveBeenCalled();
    expect(hook.result.current.highlightId).toBeUndefined();
    expect(hook.result.current.jumpTo).toBeUndefined();
  });

  it('highlights nothing for a newest match that is not loaded', async () => {
    searchHistory.mockResolvedValue(result(['a']));
    const hook = setup();

    await find(hook, 'needle');

    expect(loadOlder).not.toHaveBeenCalled();
    expect(hook.result.current.highlightId).toBeUndefined();
    expect(hook.result.current.jumpTo).toBeUndefined();
  });
});

describe('stepping', () => {
  it('moves between loaded matches without loading anything, wrapping at both ends', async () => {
    searchHistory.mockResolvedValue(result(['c', 'd']));
    const hook = setup();
    await find(hook, 'needle');

    await act(async () => hook.result.current.previous());
    expect(hook.result.current).toMatchObject({ position: 1, highlightId: 'c' });
    await act(async () => hook.result.current.previous());
    expect(hook.result.current.position).toBe(2);
    await act(async () => hook.result.current.next());
    expect(hook.result.current.position).toBe(1);
    expect(loadOlder).not.toHaveBeenCalled();
  });

  it('loads through to a match above the loaded history in one request, then jumps', async () => {
    searchHistory.mockResolvedValue(result(['a', 'd']));
    const hook = setup();
    await find(hook, 'needle');

    await act(async () => hook.result.current.previous());

    expect(loadOlder).toHaveBeenCalledTimes(1);
    expect(loadOlder).toHaveBeenCalledWith('a-item');
    expect(hook.result.current).toMatchObject({
      position: 1,
      opening: false,
      highlightId: 'a',
      highlightItemId: 'a-item',
    });
    expect(hook.result.current.jumpTo).toMatchObject({ id: 'a', itemId: 'a-item' });
  });

  it('loads the page down to an item of a turn that is shown but only partly loaded', async () => {
    searchHistory.mockResolvedValue(result(['c', 'd']));
    const hook = setup();
    await find(hook, 'needle');
    holdsHistoryItem.mockImplementation((itemId) => itemId !== 'c-item');

    await act(async () => hook.result.current.previous());

    expect(loadOlder).toHaveBeenCalledTimes(1);
    expect(loadOlder).toHaveBeenCalledWith('c-item');
    expect(hook.result.current).toMatchObject({ position: 1, opening: false, highlightId: 'c' });
    expect(hook.result.current.jumpTo).toMatchObject({ id: 'c' });
  });

  it('reports an item of a partly loaded turn that cannot be loaded', async () => {
    searchHistory.mockResolvedValue(result(['c', 'd']));
    loadOlder.mockResolvedValue(false);
    const hook = setup();
    await find(hook, 'needle');
    holdsHistoryItem.mockReturnValue(false);

    await act(async () => hook.result.current.previous());

    expect(hook.result.current).toMatchObject({ failed: true, opening: false });
  });

  it('shows a loading state while the match is loading', async () => {
    searchHistory.mockResolvedValue(result(['a', 'd']));
    let finish!: (loaded: boolean) => void;
    loadOlder.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const hook = setup();
    await find(hook, 'needle');

    act(() => hook.result.current.previous());
    expect(hook.result.current.opening).toBe(true);
    await act(async () => finish(true));

    expect(hook.result.current.opening).toBe(false);
  });

  it('reports a match the daemon can no longer find', async () => {
    searchHistory.mockResolvedValue(result(['a', 'd']));
    loadOlder.mockResolvedValue(false);
    const hook = setup();
    await find(hook, 'needle');

    await act(async () => hook.result.current.previous());

    expect(hook.result.current).toMatchObject({ failed: true, opening: false });
    expect(hook.result.current.jumpTo?.seq).toBe(1);
    expect(searchHistory).toHaveBeenCalledTimes(2);
  });

  it('does nothing without matches', async () => {
    searchHistory.mockResolvedValue(result([]));
    const hook = setup();
    await find(hook, 'needle');

    await act(async () => hook.result.current.next());

    expect(hook.result.current).toMatchObject({ total: 0, position: 0 });
    expect(loadOlder).not.toHaveBeenCalled();
  });
});

describe('while the transcript changes', () => {
  it('refreshes the count once per pause as the tail streams, keeping the active occurrence', async () => {
    searchHistory.mockResolvedValueOnce(result(['c', 'd']));
    const hook = setup();
    await find(hook, 'needle');
    await act(async () => hook.result.current.previous());
    expect(hook.result.current.position).toBe(1);

    searchHistory.mockResolvedValue({ total: 3, matches: [match('c'), match('d'), match('d', 1)] });
    hook.rerender({ list: [message('c'), message('d', 'd more')] });
    hook.rerender({ list: [message('c'), message('d', 'd more and more')] });
    await act(() => vi.advanceTimersByTimeAsync(FIND_DEBOUNCE_MS));

    expect(searchHistory).toHaveBeenCalledTimes(2);
    expect(hook.result.current).toMatchObject({ total: 3, position: 1 });
  });

  it('does not search again when an older page lands', async () => {
    searchHistory.mockResolvedValue(result(['c', 'd']));
    const hook = setup();
    await find(hook, 'needle');

    hook.rerender({ list: [message('b'), ...held] });
    await act(() => vi.advanceTimersByTimeAsync(FIND_DEBOUNCE_MS * 2));

    expect(searchHistory).toHaveBeenCalledTimes(1);
  });

  it('resets everything on close', async () => {
    searchHistory.mockResolvedValue(result(['c', 'd']));
    const hook = setup();
    await find(hook, 'needle');

    act(() => hook.result.current.close());

    expect(hook.result.current).toMatchObject({
      isOpen: false,
      query: '',
      total: 0,
      highlightId: undefined,
      jumpTo: undefined,
    });
  });
});
