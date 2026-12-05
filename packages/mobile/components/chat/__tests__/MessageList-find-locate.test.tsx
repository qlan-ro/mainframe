import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import React from 'react';
import { FlatList as NativeFlatList } from 'react-native';
import type { LaidOut } from '../../../vitest.rn-mock';
import type { DisplayContent, DisplayMessage } from '@qlan-ro/mainframe-types';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('react-native-reanimated', () => ({
  default: { View: () => null },
  useSharedValue: (v: number) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withTiming: (v: number) => v,
  withRepeat: (v: number) => v,
  Easing: { linear: (v: number) => v },
}));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../UserTurn', () => ({
  UserTurn: ({ content }: { content: Array<{ text?: string }> }) =>
    React.createElement('p', { 'data-testid': 'user-row' }, content[0]?.text),
}));
vi.mock('../AssistantContentBlock', () => ({
  AssistantContentBlock: ({ block }: { block: { text?: string } }) =>
    React.createElement('p', { 'data-testid': `block-${block.text}` }, block.text),
}));
vi.mock('../ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../CopyButton', () => ({ CopyButton: () => null }));
vi.mock('../ForkButton', () => ({ ForkButton: () => null }));
vi.mock('../../../lib/api', () => ({ getToolResultContent: vi.fn() }));
vi.mock('../tools/SkillLoadedCard', () => ({ SkillLoadedCard: () => null }));
vi.mock('../tools/CompactionPill', () => ({ CompactionPill: () => null }));

vi.mock('../compact/CompactAssistantMessage', () => ({ CompactAssistantMessage: () => null }));

import { MessageList } from '../MessageList';

const prose = (itemId: string): DisplayContent =>
  ({
    type: 'text',
    text: itemId,
    segment: { itemId, key: JSON.stringify([itemId, 0]), origin: 'replay', streaming: false },
  }) as DisplayContent;
const turn = (id: string, ...itemIds: string[]): DisplayMessage => ({
  id,
  chatId: 'chat',
  type: 'assistant',
  content: itemIds.map(prose),
  timestamp: '2026-09-01T10:00:00.000Z',
});

const FlatList = NativeFlatList as unknown as {
  lastProps: Record<string, unknown> | null;
  scrolls: Array<Record<string, unknown>>;
  scroller: object;
};
type ListHandlers = {
  onLayout: (event: { nativeEvent: { layout: { height: number } } }) => void;
  onContentSizeChange: (width: number, height: number) => void;
  onScrollBeginDrag: (event: unknown) => void;
  onScrollToIndexFailed: (info: { index: number; averageItemLength: number }) => void;
};
const list = () => FlatList.lastProps as unknown as ListHandlers;
const touch = {
  nativeEvent: { contentOffset: { y: 0 }, contentSize: { height: 99999 }, layoutMeasurement: { height: 800 } },
};

/** A turn of five items as one row, the newest, so it is the first row of the inverted list. */
const huge = turn('turn', 'i1', 'i2', 'i3', 'i4', 'i5');
const older = turn('older', 'o1');
const messages = [older, huge];

/** The block's slot and the turn's row, as laid out natively; `place` is the native frame `measureLayout` reports. */
function layOut(view: ReturnType<typeof render>, itemId: string, place: { row: number[]; block: number[] }) {
  const slot = view.getByTestId(`block-${itemId}`).parentElement as LaidOut;
  const row = slot.parentElement as LaidOut;
  const frame =
    (box: number[]): LaidOut['measureLayout'] =>
    (relativeTo, ok) => {
      expect(relativeTo).toBe(FlatList.scroller);
      ok(0, box[0]!, 390, box[1]!);
    };
  row.measureLayout = frame(place.row);
  slot.measureLayout = frame(place.block);
  return { row, slot };
}

beforeEach(() => {
  FlatList.scrolls.length = 0;
});

describe('scrolling to a find hit inside a tall turn', () => {
  it('centres the block showing the hit, not the turn', () => {
    const view = render(
      <MessageList messages={messages} jumpTo={{ id: 'turn', itemId: 'i2', seq: 1 }} highlightItemId="i2" />,
    );
    act(() => list().onLayout({ nativeEvent: { layout: { height: 800 } } }));
    act(() => list().onContentSizeChange(390, 10000));

    // The turn is brought into the list first, then the block reports where it sits.
    expect(FlatList.scrolls).toEqual([{ kind: 'index', index: 0, viewPosition: 0.5, animated: false }]);
    const { slot } = layOut(view, 'i2', { row: [8, 5000], block: [1008, 100] });
    act(() => slot.onLayout?.({}));

    expect(FlatList.scrolls.at(-1)).toEqual({ kind: 'offset', offset: 8 + 5000 - 1000 - 50 - 400, animated: false });
  });

  it('lands on the block that holds the hit, whichever item of the turn it is', () => {
    const offsets: number[] = [];
    for (const [itemId, blockY] of [
      ['i2', 1008],
      ['i4', 3008],
    ] as const) {
      FlatList.scrolls.length = 0;
      const view = render(
        <MessageList messages={messages} jumpTo={{ id: 'turn', itemId, seq: 1 }} highlightItemId={itemId} />,
      );
      act(() => list().onLayout({ nativeEvent: { layout: { height: 800 } } }));
      act(() => list().onContentSizeChange(390, 10000));
      const { slot } = layOut(view, itemId, { row: [8, 5000], block: [blockY, 100] });
      act(() => slot.onLayout?.({}));
      offsets.push((FlatList.scrolls.at(-1) as { offset: number }).offset);
      view.unmount();
    }
    expect(offsets[0]! - offsets[1]!).toBe(2000);
  });

  it('follows the block when the layout above it shifts, until the reader touches the list', () => {
    const view = render(
      <MessageList messages={messages} jumpTo={{ id: 'turn', itemId: 'i3', seq: 1 }} highlightItemId="i3" />,
    );
    act(() => list().onLayout({ nativeEvent: { layout: { height: 800 } } }));
    act(() => list().onContentSizeChange(390, 10000));
    const { slot, row } = layOut(view, 'i3', { row: [8, 5000], block: [2008, 100] });
    act(() => slot.onLayout?.({}));
    const first = FlatList.scrolls.length;

    // An image above the block finished loading: the turn grew by 300 and the block moved down by 300.
    layOut(view, 'i3', { row: [8, 5300], block: [2308, 100] });
    act(() => row.onLayout?.({}));
    expect(FlatList.scrolls).toHaveLength(first + 1);

    act(() => list().onScrollBeginDrag(touch));
    layOut(view, 'i3', { row: [8, 5600], block: [2608, 100] });
    act(() => row.onLayout?.({}));
    expect(FlatList.scrolls).toHaveLength(first + 1);
  });

  it('keeps the request while the list is still bringing the turn into view', () => {
    vi.useFakeTimers();
    render(<MessageList messages={messages} jumpTo={{ id: 'older', itemId: 'o1', seq: 1 }} highlightItemId="o1" />);
    FlatList.scrolls.length = 0;

    act(() => list().onScrollToIndexFailed({ index: 1, averageItemLength: 100 }));
    act(() => void vi.advanceTimersByTime(100));

    expect(FlatList.scrolls).toEqual([
      { kind: 'offset', offset: 100, animated: false },
      { kind: 'index', index: 1, viewPosition: 0.5, animated: false },
    ]);
    vi.useRealTimers();
  });

  it('waits for the turn to be in the list when the page holding it is still landing', () => {
    const { rerender } = render(<MessageList messages={[huge]} jumpTo={{ id: 'older', itemId: 'o1', seq: 1 }} />);
    expect(FlatList.scrolls).toEqual([]);

    rerender(<MessageList messages={messages} jumpTo={{ id: 'older', itemId: 'o1', seq: 1 }} />);

    expect(FlatList.scrolls).toEqual([{ kind: 'index', index: 1, viewPosition: 0.5, animated: false }]);

    rerender(
      <MessageList messages={[turn('newer', 'n1'), ...messages]} jumpTo={{ id: 'older', itemId: 'o1', seq: 1 }} />,
    );
    expect(FlatList.scrolls).toHaveLength(1);
  });

  it('locates the block once a page that was accepted a render earlier shows it', () => {
    const partial = turn('turn', 'i4', 'i5');
    const request = { id: 'turn', itemId: 'i2', seq: 1 };
    const view = render(<MessageList messages={[older, partial]} jumpTo={request} highlightItemId="i2" />);
    act(() => list().onLayout({ nativeEvent: { layout: { height: 800 } } }));
    act(() => list().onContentSizeChange(390, 10000));
    expect(view.queryByTestId('block-i2')).toBeNull();

    view.rerender(<MessageList messages={[older, huge]} jumpTo={request} highlightItemId="i2" />);
    const { slot } = layOut(view, 'i2', { row: [8, 5000], block: [1008, 100] });
    act(() => slot.onLayout?.({}));

    expect(FlatList.scrolls.at(-1)).toEqual({ kind: 'offset', offset: 3558, animated: false });
  });

  it('centres a row that is not an assistant turn', () => {
    const user: DisplayMessage = { ...turn('question', 'q1'), type: 'user' };
    render(<MessageList messages={[user]} jumpTo={{ id: 'question', itemId: 'q1', seq: 1 }} />);
    expect(FlatList.scrolls).toEqual([{ kind: 'index', index: 0, viewPosition: 0.5, animated: true }]);
  });

  it('stays centred on the turn when no block of it shows the item', () => {
    render(<MessageList messages={messages} jumpTo={{ id: 'turn', itemId: 'not-in-the-turn', seq: 1 }} />);
    expect(FlatList.scrolls).toEqual([{ kind: 'index', index: 0, viewPosition: 0.5, animated: false }]);
  });
});

describe('the highlight of a find hit', () => {
  it('tints the block holding the hit, not the whole turn', () => {
    const view = render(<MessageList messages={messages} highlightId="turn" highlightItemId="i4" />);

    const tinted = view.getAllByTestId('mf-find-highlight');
    expect(tinted).toHaveLength(1);
    expect(tinted[0]!.querySelector('[data-testid="block-i4"]')).not.toBeNull();
    expect(tinted[0]!.querySelector('[data-testid="block-i1"]')).toBeNull();
  });

  it('keeps a block mounted when it becomes the hit', () => {
    const view = render(<MessageList messages={messages} highlightId="turn" highlightItemId="i1" />);
    const block = view.getByTestId('block-i4');

    view.rerender(<MessageList messages={messages} highlightId="turn" highlightItemId="i4" />);

    expect(view.getByTestId('block-i4')).toBe(block);
  });

  it('tints the row when the hit is not a block of an assistant turn', () => {
    const user: DisplayMessage = { ...turn('question', 'q1'), type: 'user' };
    const view = render(<MessageList messages={[user, huge]} highlightId="question" highlightItemId="q1" />);

    expect(view.getAllByTestId('mf-find-highlight')).toHaveLength(1);
    expect(view.getByTestId('mf-find-highlight').querySelector('[data-testid="user-row"]')).not.toBeNull();
  });

  it('tints the row of a turn whose blocks cannot name the item', () => {
    const view = render(<MessageList messages={messages} highlightId="turn" highlightItemId="unknown" />);

    expect(view.getAllByTestId('mf-find-highlight')).toHaveLength(1);
    expect(view.getByTestId('mf-find-highlight').querySelector('[data-testid="block-i1"]')).not.toBeNull();
  });
});
