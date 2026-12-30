import { act, renderHook } from '@testing-library/react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';
import { useTabPage, useTabScroll } from '../tab-scroll';

vi.mock('expo-router', () => ({ useIsFocused: () => true }));

beforeEach(() => useTabScroll.setState(useTabScroll.getInitialState(), true));

it('folds the tabs on the way down, brings them back on the way up and at the top, and ignores the spring at the end', () => {
  const { result } = renderHook(() => useTabPage('sessions', () => {}));
  const scroll = (y: number) =>
    act(() =>
      result.current.scroll.onScroll({
        nativeEvent: { contentOffset: { y }, contentSize: { height: 1000 }, layoutMeasurement: { height: 600 } },
      } as NativeSyntheticEvent<NativeScrollEvent>),
    );
  const look = () => [useTabScroll.getState().folded, result.current.compact];
  scroll(10);
  expect(look()).toEqual([false, false]);
  scroll(80);
  expect(look()).toEqual([true, true]);
  scroll(75);
  expect(look()).toEqual([true, true]);
  scroll(400);
  scroll(440);
  scroll(400);
  expect(look()).toEqual([true, true]);
  scroll(380);
  expect(look()).toEqual([false, true]);
  scroll(395);
  scroll(0);
  expect(look()).toEqual([false, false]);
});
