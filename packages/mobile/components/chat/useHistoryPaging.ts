import { useCallback, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import type { HistoryView } from '../../lib/acp/history';

// The inverted list reaches its oldest edge within one viewport height.
export const END_REACHED_THRESHOLD = 1;

export function useHistoryPaging(
  history: HistoryView | undefined,
  onLoadOlder: (() => void) | undefined,
  cancelLocating: () => void,
) {
  // A short chat can mount at the edge, so only a gesture can trigger automatic paging.
  const gesture = useRef(false);
  const paging = useRef({ history, onLoadOlder });
  paging.current = { history, onLoadOlder };
  const pageIfNearTop = useCallback((event?: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { history: held, onLoadOlder: load } = paging.current;
    if (!gesture.current || !held?.hasMore || held.loading || held.error) return;
    if (event) {
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const distance = contentSize.height - contentOffset.y - layoutMeasurement.height;
      if (distance > layoutMeasurement.height * END_REACHED_THRESHOLD) return;
    }
    load?.();
  }, []);

  const startDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      gesture.current = true;
      cancelLocating();
      pageIfNearTop(event);
    },
    [cancelLocating, pageIfNearTop],
  );
  const continueGesture = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      gesture.current = true;
      pageIfNearTop(event);
    },
    [pageIfNearTop],
  );
  // A fling goes on as momentum, which starts its own gesture.
  const endDrag = useCallback(() => {
    gesture.current = false;
  }, []);
  const handleEndReached = useCallback(() => pageIfNearTop(), [pageIfNearTop]);

  return { pageIfNearTop, startDrag, continueGesture, endDrag, handleEndReached };
}
