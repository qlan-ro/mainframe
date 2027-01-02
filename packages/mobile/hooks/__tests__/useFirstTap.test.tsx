import { renderHook } from '@testing-library/react';
import type { GestureResponderEvent } from 'react-native';
import { expect, it, vi } from 'vitest';
import { useFirstTap } from '../useFirstTap';

it('runs every screen reader tap, which has no place on the screen', () => {
  const { result } = renderHook(useFirstTap);
  const action = vi.fn();
  const activate = () => result.current(action)({ nativeEvent: {} } as GestureResponderEvent);
  activate();
  activate();
  expect(action).toHaveBeenCalledTimes(2);
});
