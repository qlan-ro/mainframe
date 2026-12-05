import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import React from 'react';
import { FlatList as NativeFlatList } from 'react-native';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import type { HistoryView } from '../../../lib/acp/history';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({ testID, children }: { testID?: string; children?: React.ReactNode }) =>
    React.createElement('div', { 'data-testid': testID }, children);
  return {
    default: { View: AnimatedView },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (v: number) => v,
    withRepeat: (v: number) => v,
    Easing: { linear: (v: number) => v },
  };
});
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../UserTurn', () => ({
  UserTurn: ({ content }: { content: Array<{ text?: string }> }) =>
    React.createElement('p', { 'data-testid': 'user-row' }, content[0]?.text),
}));
const rendered = vi.hoisted(() => ({ assistantRows: 0 }));
vi.mock('../AssistantMessage', () => ({
  AssistantMessage: ({ content, onFork }: { content: Array<{ text?: string }>; onFork?: () => void }) => {
    rendered.assistantRows += 1;
    return React.createElement(
      'p',
      { 'data-testid': 'assistant-row' },
      content[0]?.text,
      onFork ? React.createElement('button', { 'data-testid': `fork-${content[0]?.text}`, onClick: onFork }) : null,
    );
  },
}));
vi.mock('../../../lib/api', () => ({ getToolResultContent: vi.fn() }));
vi.mock('../tools/SkillLoadedCard', () => ({ SkillLoadedCard: () => null }));
vi.mock('../tools/CompactionPill', () => ({ CompactionPill: () => null }));

vi.mock('../compact/CompactAssistantMessage', () => ({ CompactAssistantMessage: () => null }));

import { MessageList } from '../MessageList';

const message = (id: string, text = id): DisplayMessage => ({
  id,
  chatId: 'chat',
  type: 'assistant',
  content: [{ type: 'text', text }],
  timestamp: '2026-09-01T10:00:00.000Z',
});
const messages = [message('a'), message('b'), message('c')];

/** The vitest react-native mock records the props and imperative scrolls of its FlatList. */
const FlatList = NativeFlatList as unknown as {
  lastProps: Record<string, unknown> | null;
  scrolls: Array<Record<string, unknown>>;
};

type ScrollEvent = {
  nativeEvent: { contentOffset: { y: number }; contentSize: { height: number }; layoutMeasurement: { height: number } };
};
type ListHandlers = {
  onEndReached: () => void;
  onScroll: (event: ScrollEvent) => void;
  onScrollBeginDrag: (event: ScrollEvent) => void;
  onScrollEndDrag: (event: ScrollEvent) => void;
  onMomentumScrollBegin: (event: ScrollEvent) => void;
  onMomentumScrollEnd: (event: ScrollEvent) => void;
  onScrollToIndexFailed: (info: { index: number; averageItemLength: number }) => void;
};
const list = () => FlatList.lastProps as unknown as ListHandlers;

/** A 2000-tall list in an 800-tall viewport, `fromEnd` points from its oldest end (offset 1200 = at the end). */
const scrolled = (fromEnd: number): ScrollEvent => ({
  nativeEvent: {
    contentOffset: { y: 1200 - fromEnd },
    contentSize: { height: 2000 },
    layoutMeasurement: { height: 800 },
  },
});
const atTop = scrolled(0);
const farFromTop = scrolled(1500);

beforeEach(() => {
  FlatList.scrolls.length = 0;
  rendered.assistantRows = 0;
});

describe('history edge row', () => {
  it('offers earlier messages while the daemon holds more', () => {
    const onLoadOlder = vi.fn();
    const { getByTestId, getByText } = render(
      <MessageList
        messages={messages}
        history={{ hasMore: true, floorItemId: 'a', loading: false }}
        onLoadOlder={onLoadOlder}
      />,
    );

    fireEvent.click(getByTestId('mf-history-earlier'));

    expect(getByText('Earlier messages')).toBeTruthy();
    expect(onLoadOlder).toHaveBeenCalledTimes(1);
  });

  it('shows progress while a page loads, with no load action', () => {
    const { getByTestId, queryByTestId } = render(
      <MessageList messages={messages} history={{ hasMore: true, floorItemId: 'a', loading: true }} />,
    );

    expect(getByTestId('mf-history-loading')).toBeTruthy();
    expect(queryByTestId('mf-history-earlier')).toBeNull();
  });

  it('offers a retry after a failed page', () => {
    const onLoadOlder = vi.fn();
    const { getByTestId } = render(
      <MessageList
        messages={messages}
        history={{ hasMore: true, floorItemId: 'a', loading: false, error: 'offline' }}
        onLoadOlder={onLoadOlder}
      />,
    );

    fireEvent.click(getByTestId('mf-history-error'));

    expect(onLoadOlder).toHaveBeenCalledTimes(1);
  });

  it('marks the beginning once the first container is held', () => {
    const { getByTestId, queryByTestId } = render(
      <MessageList messages={messages} history={{ hasMore: false, floorItemId: 'a', loading: false }} />,
    );

    expect(getByTestId('mf-history-beginning')).toBeTruthy();
    expect(queryByTestId('mf-history-earlier')).toBeNull();
  });

  it('renders no edge row for a daemon that never windows', () => {
    const { queryByTestId } = render(<MessageList messages={messages} history={{ hasMore: false, loading: false }} />);
    expect(queryByTestId('mf-history-beginning')).toBeNull();
  });

  it('renders no edge row without history state or messages', () => {
    const none = render(<MessageList messages={messages} />);
    expect(none.queryByTestId('mf-history-beginning')).toBeNull();
    const empty = render(<MessageList messages={[]} history={{ hasMore: false, floorItemId: 'a', loading: false }} />);
    expect(empty.queryByTestId('mf-history-beginning')).toBeNull();
  });
});

describe('fork with a window of history', () => {
  const user = (id: string): DisplayMessage => ({ ...message(id), type: 'user' });
  const window = [message('a0'), user('u1'), message('a1'), user('u2'), message('a2')];

  it('offers Fork on the turn above the first loaded user message while older history exists', () => {
    const { queryByTestId } = render(
      <MessageList messages={window} history={{ hasMore: true, floorItemId: 'a0', loading: false }} onFork={vi.fn()} />,
    );

    expect(queryByTestId('fork-a0')).not.toBeNull();
    expect(queryByTestId('fork-a1')).not.toBeNull();
  });

  it('leaves the previous reply settled when the next sent prompt starts running', () => {
    const nextTurn = [window[0]!, window[1]!, window[2]!, window[3]!];
    const { rerender } = render(<MessageList messages={nextTurn} />);
    rendered.assistantRows = 0;
    rerender(<MessageList messages={nextTurn} isWorking />);
    expect(rendered.assistantRows).toBe(0);
  });

  it('keeps the previous reply settled when an idle send is still optimistic', () => {
    const history = window.slice(0, 3);
    const pending = { ...user('pending:next'), metadata: { pending: true, sentWhileRunning: false } };
    const { rerender } = render(<MessageList messages={history} />);
    rendered.assistantRows = 0;
    rerender(<MessageList messages={[...history, pending]} isWorking />);
    rerender(<MessageList messages={[...history, user('u2')]} isWorking />);
    expect(rendered.assistantRows).toBe(0);
  });

  it('keeps settled forkable rows memoized while the live turn changes', () => {
    const onFork = vi.fn();
    const history = { hasMore: true, floorItemId: 'a0', loading: false };
    const { rerender, getByTestId } = render(
      <MessageList messages={window} history={history} isWorking onFork={onFork} />,
    );
    rendered.assistantRows = 0;
    rerender(
      <MessageList
        messages={[...window.slice(0, -1), message('a2', 'new text')]}
        history={history}
        isWorking
        onFork={onFork}
      />,
    );

    expect(rendered.assistantRows).toBe(1);
    fireEvent.click(getByTestId('fork-a1'));
    expect(onFork).toHaveBeenCalledWith({ kind: 'before', messageId: 'u2' });
  });

  it('keeps hiding it when the whole chat is loaded and that user message is the first', () => {
    const { queryByTestId } = render(
      <MessageList
        messages={window}
        history={{ hasMore: false, floorItemId: 'a0', loading: false }}
        onFork={vi.fn()}
      />,
    );

    expect(queryByTestId('fork-a0')).toBeNull();
    expect(queryByTestId('fork-a1')).not.toBeNull();
  });
});

describe('scrolling up', () => {
  const windowed = { hasMore: true, floorItemId: 'a', loading: false };
  const view = (history: HistoryView, onLoadOlder = vi.fn()) => (
    <MessageList messages={messages} history={history} onLoadOlder={onLoadOlder} />
  );

  it('does not page until the user touches the list', () => {
    const onLoadOlder = vi.fn();
    render(view(windowed, onLoadOlder));

    act(() => list().onEndReached());
    act(() => list().onScroll(atTop));

    expect(onLoadOlder).not.toHaveBeenCalled();
  });

  it('pages when a drag starts at the top, and again while the drag keeps going', () => {
    const onLoadOlder = vi.fn();
    const { rerender } = render(view(windowed, onLoadOlder));

    act(() => list().onScrollBeginDrag(atTop));
    expect(onLoadOlder).toHaveBeenCalledTimes(1);

    // The page arrives under the reader's finger, who keeps scrolling.
    rerender(view({ ...windowed, loading: true }, onLoadOlder));
    act(() => list().onScroll(atTop));
    expect(onLoadOlder).toHaveBeenCalledTimes(1);
    rerender(view({ ...windowed, floorItemId: 'z', loading: false }, onLoadOlder));
    act(() => list().onScroll(atTop));
    expect(onLoadOlder).toHaveBeenCalledTimes(2);
  });

  it('pages on the next swipe when a page landed while the reader rested at the top', () => {
    const onLoadOlder = vi.fn();
    const { rerender } = render(view(windowed, onLoadOlder));
    act(() => list().onScrollBeginDrag(atTop));
    act(() => list().onScrollEndDrag(atTop));
    expect(onLoadOlder).toHaveBeenCalledTimes(1);

    // The page lands; the content grew, so the list reports its end once more — with no finger down.
    rerender(view({ ...windowed, floorItemId: 'z' }, onLoadOlder));
    act(() => list().onEndReached());
    expect(onLoadOlder).toHaveBeenCalledTimes(1);

    // The reader swipes again at the top: that must page, without waiting for the edge row to be tapped.
    act(() => list().onScrollBeginDrag(atTop));
    expect(onLoadOlder).toHaveBeenCalledTimes(2);
  });

  it('pages while a fling coasts into the top', () => {
    const onLoadOlder = vi.fn();
    render(view(windowed, onLoadOlder));

    act(() => list().onScrollBeginDrag(farFromTop));
    act(() => list().onScrollEndDrag(farFromTop));
    act(() => list().onMomentumScrollBegin(farFromTop));
    expect(onLoadOlder).not.toHaveBeenCalled();
    act(() => list().onScroll(atTop));
    expect(onLoadOlder).toHaveBeenCalledTimes(1);
  });

  it('does not page from a position far from the top, nor once the touch is over', () => {
    const onLoadOlder = vi.fn();
    render(view(windowed, onLoadOlder));

    act(() => list().onScrollBeginDrag(farFromTop));
    act(() => list().onScroll(farFromTop));
    expect(onLoadOlder).not.toHaveBeenCalled();

    act(() => list().onScrollEndDrag(farFromTop));
    act(() => list().onMomentumScrollEnd(atTop));
    act(() => list().onScroll(atTop));
    act(() => list().onEndReached());
    expect(onLoadOlder).not.toHaveBeenCalled();
  });

  it('pages when the list reports its end during a gesture', () => {
    const onLoadOlder = vi.fn();
    render(view(windowed, onLoadOlder));

    act(() => list().onScrollBeginDrag(farFromTop));
    act(() => list().onEndReached());

    expect(onLoadOlder).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['nothing older', { hasMore: false, floorItemId: 'a', loading: false }],
    ['a page loading', { hasMore: true, floorItemId: 'a', loading: true }],
    ['a failed page', { hasMore: true, floorItemId: 'a', loading: false, error: 'offline' }],
  ])('does not page with %s', (_name, history) => {
    const onLoadOlder = vi.fn();
    render(view(history, onLoadOlder));

    act(() => list().onScrollBeginDrag(atTop));
    act(() => list().onEndReached());

    expect(onLoadOlder).not.toHaveBeenCalled();
  });
});

describe('re-rendering for progress state', () => {
  it('does not re-render the rows when only a page loading changes', () => {
    const idle = { hasMore: true, floorItemId: 'a', loading: false };
    const { rerender } = render(<MessageList messages={messages} history={idle} />);
    const first = rendered.assistantRows;
    expect(first).toBe(3);

    rerender(<MessageList messages={messages} history={{ ...idle, loading: true }} />);
    rerender(<MessageList messages={messages} history={idle} />);

    expect(rendered.assistantRows).toBe(first);
  });

  it('still re-renders a row whose message changed', () => {
    const { rerender } = render(<MessageList messages={messages} />);
    rendered.assistantRows = 0;

    rerender(<MessageList messages={[messages[0]!, messages[1]!, message('c', 'changed')]} />);

    expect(rendered.assistantRows).toBe(1);
  });
});

describe('jumping to a message', () => {
  it('scrolls to the message in the inverted list, once per request', () => {
    const { rerender } = render(<MessageList messages={messages} jumpTo={{ id: 'a', seq: 1 }} />);
    // Newest first: c, b, a.
    expect(FlatList.scrolls).toEqual([{ kind: 'index', index: 2, viewPosition: 0.5, animated: true }]);

    rerender(<MessageList messages={[...messages, message('d')]} jumpTo={{ id: 'a', seq: 1 }} />);
    expect(FlatList.scrolls).toHaveLength(1);

    rerender(<MessageList messages={[...messages, message('d')]} jumpTo={{ id: 'a', seq: 2 }} />);
    expect(FlatList.scrolls.at(-1)).toMatchObject({ kind: 'index', index: 3 });
  });

  it('ignores a message that is not loaded', () => {
    render(<MessageList messages={messages} jumpTo={{ id: 'zzz', seq: 1 }} />);
    expect(FlatList.scrolls).toEqual([]);
  });

  it('moves near an unmeasured target before retrying', () => {
    vi.useFakeTimers();
    render(<MessageList messages={messages} />);

    act(() => list().onScrollToIndexFailed({ index: 2, averageItemLength: 100 }));
    expect(FlatList.scrolls).toEqual([{ kind: 'offset', offset: 200, animated: false }]);
    act(() => vi.advanceTimersByTime(100));
    expect(FlatList.scrolls.at(-1)).toEqual({ kind: 'index', index: 2, viewPosition: 0.5, animated: true });
    vi.useRealTimers();
  });

  it('tints only the message holding the active hit', () => {
    const { getAllByTestId } = render(<MessageList messages={messages} highlightId="b" />);
    expect(getAllByTestId('mf-find-highlight')).toHaveLength(1);
  });
});

describe('a page that extends the oldest turn', () => {
  const turn = (...parts: string[]): DisplayMessage => ({
    ...message('turn'),
    content: parts.map((text) => ({ type: 'text' as const, text })),
  });
  const listProps = () =>
    FlatList.lastProps as unknown as {
      data: DisplayMessage[];
      keyExtractor: (item: DisplayMessage) => string;
      inverted: boolean;
      maintainVisibleContentPosition: Record<string, number>;
    };

  it('keeps the turn as the same row, at the same end of the inverted list, with the visible-position anchor', () => {
    const history = { hasMore: true, floorItemId: 'p3', loading: false };
    const { rerender } = render(<MessageList messages={[turn('p3'), message('b')]} history={history} />);
    const before = listProps();
    const rowBefore = before.keyExtractor(before.data.at(-1)!);

    rerender(
      <MessageList messages={[turn('p1', 'p2', 'p3'), message('b')]} history={{ ...history, floorItemId: 'p1' }} />,
    );

    const after = listProps();
    expect(after.inverted).toBe(true);
    expect(after.keyExtractor(after.data.at(-1)!)).toBe(rowBefore);
    expect(after.data).toHaveLength(2);
    expect(after.maintainVisibleContentPosition).toMatchObject({ minIndexForVisible: 0 });
  });
});
