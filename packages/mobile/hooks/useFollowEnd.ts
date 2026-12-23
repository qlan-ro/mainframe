import { useCallback, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

/** Still at the end with a line of the last message out of sight. */
const NEAR = 40;

/** Props that open a conversation at its newest message and keep it there, until the reader scrolls back. */
export function useFollowEnd() {
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const following = useRef(true);
  const onScroll = useCallback(({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    following.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - NEAR;
  }, []);
  const follow = useCallback(() => {
    if (following.current) ref.current?.scrollToEnd({ animated: false });
  }, []);
  // The keyboard and the voice panel change the room, new words change the content.
  return { ref, onScroll, scrollEventThrottle: 16, onContentSizeChange: follow, onLayout: follow };
}
