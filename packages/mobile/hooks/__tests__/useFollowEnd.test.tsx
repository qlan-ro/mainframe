import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useFollowEnd } from '../useFollowEnd';

const at = (y: number) =>
  ({
    nativeEvent: { contentOffset: { y }, layoutMeasurement: { height: 500 }, contentSize: { height: 2000 } },
  }) as Parameters<ReturnType<typeof useFollowEnd>['onScroll']>[0];

it('stays at the newest message until the reader scrolls back, and follows again from the end', () => {
  const scrollToEnd = vi.fn();
  const { current: list } = renderHook(useFollowEnd).result;
  list.ref.current = { scrollToEnd } as unknown as typeof list.ref.current;
  list.onContentSizeChange();
  expect(scrollToEnd).toHaveBeenCalledTimes(1);
  list.onScroll(at(600));
  list.onContentSizeChange();
  expect(scrollToEnd).toHaveBeenCalledTimes(1);
  list.onScroll(at(1480));
  list.onLayout();
  expect(scrollToEnd).toHaveBeenCalledTimes(2);
});
