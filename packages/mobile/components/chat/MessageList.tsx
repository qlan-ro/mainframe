import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import type { HistoryView } from '../../lib/acp/history';
import { MessageRow, WorkingRow, type MessageRowActions } from './MessageRow';
import { HistoryEdgeRow } from './HistoryEdgeRow';
import { ToolResultChatProvider } from './tools/ToolResultExpand';
import { EarlierStepsProvider, type EarlierSteps } from './tools/EarlierSteps';
import { forkPoints } from '../../lib/fork-point';
import { liveAssistantId } from '../../lib/turn-settled';
import { blockIndexOfItem, centerOffset } from '../../lib/find-target';
import { FindTargetProvider, type FindTarget } from './FindTarget';
import { useDisclosureStore } from '../../store/disclosure';
import { useSettingsStore } from '../../store/settings';
import { useCompactModel } from '../../hooks/useCompactModel';
import { CompactTranscriptProvider } from './compact/CompactTranscriptContext';

import { END_REACHED_THRESHOLD, useHistoryPaging } from './useHistoryPaging';
const CONTENT_STYLE = { paddingVertical: 8, gap: 14 };
const VISIBLE_POSITION = { minIndexForVisible: 0, autoscrollToTopThreshold: 80 };
const messageKey = (item: DisplayMessage) => item.id;

type ViewRef = Parameters<FindTarget['onLocated']>[0];

interface MessageListProps extends MessageRowActions {
  messages: DisplayMessage[];
  /** The daemon chat these messages belong to — lets truncated tool results fetch their full output. */
  chatId?: string;
  chatAdapterId?: string;
  isWorking?: boolean;
  /** Keeps the working row visible while Stop is in flight. */
  isStopping?: boolean;
  /** Older-history state of a windowed chat; omitted for chats that hold their whole transcript. */
  history?: HistoryView;
  /** Loads the next older page. Called on a scroll gesture near the top, or from the edge row. */
  onLoadOlder?: () => void;
  /** Loads a subagent card's earlier steps when the window holds the card only as context. */
  earlierSteps?: EarlierSteps;
  /** Scroll the list to this message (a find hit); each `seq` requests one scroll. With `itemId` the list
   *  centres the block showing that item, not the whole turn the item sits in. */
  jumpTo?: { id: string; itemId?: string; seq: number };
  /** The message the active find hit is in. */
  highlightId?: string;
  /** The item the active find hit is in; the block showing it is tinted instead of the whole turn. */
  highlightItemId?: string;
  /** The tool call a permission gate is waiting on; Compact marks its row as awaiting approval. */
  pendingToolItemId?: string;
  /** A background agent is running: Compact does not fold a turn that is still open underneath it. */
  backgroundAgent?: boolean;
}

export function MessageList({
  messages,
  chatId,
  chatAdapterId,
  isWorking,
  isStopping,
  onEditQueued,
  onCopyQueued,
  onCancelQueued,
  onFork,
  history,
  onLoadOlder,
  jumpTo,
  highlightId,
  highlightItemId,
  earlierSteps,
  pendingToolItemId,
  backgroundAgent,
}: MessageListProps) {
  const transcript = useSettingsStore((state) => state.transcript);
  // Compact draws steps as separate rows and remaps find and fork destinations.
  const compact = useCompactModel(messages, {
    enabled: transcript === 'compact',
    chatId,
    isWorking,
    pendingToolItemId,
    backgroundAgent,
  });
  const rows = compact ? compact.rows : messages;
  const reversed = useMemo(() => [...rows].reverse(), [rows]);
  // Leaving the chat forgets which transcript cards were open.
  useEffect(() => (chatId ? () => useDisclosureStore.getState().clearChat(chatId) : undefined), [chatId]);
  const detailedPoints = useMemo(
    () =>
      onFork ? forkPoints(messages, { isWorking: !!isWorking, hasEarlier: history?.hasMore === true }) : undefined,
    [messages, onFork, isWorking, history?.hasMore],
  );
  const points = useMemo(
    () => (compact ? compact.forkPoints(detailedPoints) : detailedPoints),
    [compact, detailedPoints],
  );
  // A hit in a message the Compact transcript folded lands on the row that draws it.
  const found = useMemo(
    () => (compact && highlightId ? compact.resolve(highlightId, highlightItemId) : undefined),
    [compact, highlightId, highlightItemId],
  );
  const listRef = useRef<FlatList<DisplayMessage>>(null);
  const liveId = useMemo(() => (isWorking ? liveAssistantId(messages) : undefined), [messages, isWorking]);

  // Scrolling to a find hit inside a tall turn: the list scrolls to the turn first, then the block showing
  // the hit reports where it sits and the list centres it. Touching the list ends the request.
  const [locating, setLocating] = useState<FindTarget['locating']>();
  const locatingSeq = useRef<number | null>(null);
  const cancelLocating = useCallback(() => {
    if (locatingSeq.current === null) return;
    locatingSeq.current = null;
    setLocating(undefined);
  }, []);
  const { pageIfNearTop, startDrag, continueGesture, endDrag, handleEndReached } = useHistoryPaging(
    history,
    onLoadOlder,
    cancelLocating,
  );

  const viewport = useRef(0);
  const contentHeight = useRef(0);
  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    viewport.current = event.nativeEvent.layout.height;
  }, []);
  const handleContentSize = useCallback((_width: number, height: number) => {
    contentHeight.current = height;
  }, []);

  const lastRequest = useRef<{ index: number; viewPosition: number; animated: boolean } | null>(null);
  const handledJump = useRef<number | null>(null);
  useEffect(() => {
    if (!jumpTo) {
      handledJump.current = null;
      lastRequest.current = null;
      locatingSeq.current = null;
      setLocating(undefined);
      return;
    }
    if (handledJump.current === jumpTo.seq) return;
    // A target that is not in the list yet (its page is still landing) is retried when the messages change.
    const target = compact ? compact.resolve(jumpTo.id, jumpTo.itemId).rowId : jumpTo.id;
    const index = reversed.findIndex((message) => message.id === target);
    if (index < 0) return;
    handledJump.current = jumpTo.seq;
    const row = reversed[index]!;
    // The page that holds the item may have been accepted a render before the turn shows it, so an assistant
    // turn is located by its block as soon as the block appears; any other row is centred.
    const precise = jumpTo.itemId !== undefined && row.type === 'assistant';
    const request = { index, viewPosition: 0.5, animated: !precise };
    lastRequest.current = request;
    listRef.current?.scrollToIndex(request);
    locatingSeq.current = precise ? jumpTo.seq : null;
    setLocating(precise ? { itemId: jumpTo.itemId!, seq: jumpTo.seq } : undefined);
    // One scroll per request; later transcript updates must not re-scroll the list.
  }, [jumpTo, reversed, compact]);

  const onLocated = useCallback((row: ViewRef, block: ViewRef) => {
    const seq = locatingSeq.current;
    // The list's native scroll host: layouts measured against it are positions in the scroll content.
    const scroller = listRef.current?.getNativeScrollRef?.() as unknown as
      Parameters<ViewRef['measureLayout']>[0] | null;
    if (seq === null || !scroller) return;
    const ignore = () => {};
    row.measureLayout(
      scroller,
      (_rowX, rowY, _rowWidth, rowHeight) => {
        block.measureLayout(
          scroller,
          (_blockX, targetY, _blockWidth, targetHeight) => {
            if (locatingSeq.current !== seq) return;
            const offset = centerOffset({
              rowY,
              rowHeight,
              targetY,
              targetHeight,
              viewport: viewport.current,
              content: contentHeight.current,
            });
            listRef.current?.scrollToOffset({ offset, animated: false });
          },
          ignore,
        );
      },
      ignore,
    );
  }, []);
  const findTarget = useMemo<FindTarget>(
    () => ({ highlightItemId, locating, onLocated }),
    [highlightItemId, locating, onLocated],
  );

  // Rows have variable heights, so a far target may not be measured yet: jump near it, then retry.
  const handleScrollToIndexFailed = useCallback(
    ({ index, averageItemLength }: { index: number; averageItemLength: number }) => {
      listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
      setTimeout(() => {
        const request = lastRequest.current;
        listRef.current?.scrollToIndex(
          request && request.index === index ? request : { index, viewPosition: 0.5, animated: true },
        );
      }, 100);
    },
    [],
  );

  const compactActive = compact !== null;
  const liveRowId = compact ? compact.liveRowId : liveId;
  const highlightedRowId = compact ? (found?.slotted ? undefined : found?.rowId) : highlightId;
  const renderItem = useCallback(
    ({ item }: { item: DisplayMessage }) => {
      const point = points?.get(item.id);
      const highlighted =
        item.id === highlightedRowId &&
        (compactActive ||
          item.type !== 'assistant' ||
          highlightItemId === undefined ||
          blockIndexOfItem(item, highlightItemId) < 0);
      return (
        <MessageRow
          message={item}
          adapterId={chatAdapterId}
          highlighted={highlighted}
          compact={compactActive}
          forkBefore={point?.kind === 'before' ? point.messageId : point ? null : undefined}
          live={item.id === liveRowId}
          onEditQueued={onEditQueued}
          onCopyQueued={onCopyQueued}
          onCancelQueued={onCancelQueued}
          onFork={onFork}
        />
      );
    },
    [
      points,
      highlightedRowId,
      compactActive,
      highlightItemId,
      chatAdapterId,
      liveRowId,
      onEditQueued,
      onCopyQueued,
      onCancelQueued,
      onFork,
    ],
  );

  const header = useMemo(() => (isWorking ? <WorkingRow stopping={isStopping} /> : null), [isWorking, isStopping]);
  const hasMessages = messages.length > 0;
  const footer = useMemo(
    () => <HistoryEdgeRow history={history} hasMessages={hasMessages} onLoad={() => onLoadOlder?.()} />,
    [history, hasMessages, onLoadOlder],
  );

  return (
    <ToolResultChatProvider value={chatId}>
      <EarlierStepsProvider value={earlierSteps}>
        <FindTargetProvider value={findTarget}>
          <CompactProviderIfOn value={compact?.value}>
            <FlatList
              ref={listRef}
              data={reversed}
              keyExtractor={messageKey}
              inverted
              contentContainerStyle={CONTENT_STYLE}
              maintainVisibleContentPosition={VISIBLE_POSITION}
              scrollEventThrottle={100}
              onLayout={handleLayout}
              onContentSizeChange={handleContentSize}
              onScroll={pageIfNearTop}
              onScrollBeginDrag={startDrag}
              onScrollEndDrag={endDrag}
              onMomentumScrollBegin={continueGesture}
              onMomentumScrollEnd={endDrag}
              onEndReached={handleEndReached}
              onEndReachedThreshold={END_REACHED_THRESHOLD}
              onScrollToIndexFailed={handleScrollToIndexFailed}
              renderItem={renderItem}
              ListHeaderComponent={header}
              ListFooterComponent={footer}
            />
          </CompactProviderIfOn>
        </FindTargetProvider>
      </EarlierStepsProvider>
    </ToolResultChatProvider>
  );
}

function CompactProviderIfOn({
  value,
  children,
}: {
  value?: Parameters<typeof CompactTranscriptProvider>[0]['value'];
  children: React.ReactNode;
}) {
  return value ? <CompactTranscriptProvider value={value}>{children}</CompactTranscriptProvider> : <>{children}</>;
}
