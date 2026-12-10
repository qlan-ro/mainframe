import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useStableLabel } from '../use-stable-label';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('holds a label for a second, then shows the latest; new text under the same identity shows at once', () => {
  const view = renderHook(({ identity, text }) => useStableLabel({ identity, text }), {
    initialProps: { identity: 'read', text: 'Reading a' },
  });
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  const show = (identity: string, text: string) => (view.rerender({ identity, text }), view.result.current);
  wait(300);
  expect(show('edit', 'Editing b')).toBe('Reading a');
  wait(600);
  expect(show('shell', 'Running tests')).toBe('Reading a');
  wait(99);
  expect(view.result.current).toBe('Reading a');
  wait(1);
  expect(view.result.current).toBe('Running tests');

  expect(show('edit', 'Editing c')).toBe('Running tests');
  expect(show('shell', 'Running lint')).toBe('Running lint');
  expect(vi.getTimerCount(), 'the pending label is dropped').toBe(0);
  wait(1100);
  expect(view.result.current).toBe('Running lint');

  expect(show('edit', 'Editing d'), 'the second is already over').toBe('Editing d');
  show('shell', 'Running tests');
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
