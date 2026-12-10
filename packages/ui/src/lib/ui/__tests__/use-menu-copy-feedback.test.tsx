/**
 * A copy item reports what the clipboard write did, then closes its menu with an
 * Escape on `document`. With the menu already gone, that Escape would close the
 * dialog behind it instead. `MessagePathContextMenu.test.tsx` covers the menu itself.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useMenuCopyFeedback } from '../use-menu-copy-feedback';

const escape = vi.fn();
const onKeydown = (event: KeyboardEvent) => escape(event.key);

beforeEach(() => {
  vi.useFakeTimers();
  escape.mockClear();
  window.addEventListener('keydown', onKeydown);
});

afterEach(() => {
  window.removeEventListener('keydown', onKeydown);
  vi.useRealTimers();
});

function setup() {
  const { result, unmount } = renderHook(() => useMenuCopyFeedback());
  /** Starts a copy; the returned function settles its clipboard write. */
  const copy = () => {
    let settle: (copied: boolean) => void;
    const write = new Promise<boolean>((resolve) => (settle = resolve));
    act(() => result.current.onCopySelect('a', () => write)(new Event('select')));
    return () => act(async () => settle(true));
  };
  return {
    copy,
    unmount,
    status: () => result.current.statusFor('a'),
    close: () => act(() => result.current.handleOpenChange(false)),
  };
}

it('reports a copy once it settles, for as long as its menu is open', async () => {
  const { copy, close, status } = setup();
  const settle = copy();
  expect(status(), 'pending').toBe('idle');
  await settle();
  expect(status(), 'settled').toBe('copied');
  close();
  expect(status(), 'closed').toBe('idle');

  const settleLate = copy();
  close();
  await settleLate();
  expect(status(), 'settled after the close').toBe('idle');

  await copy()();
  expect(status(), 'copied after a close').toBe('copied');
  act(() => vi.advanceTimersByTime(900));
  expect(escape.mock.calls).toEqual([['Escape']]);
});

it.each([
  ['close', 'before'],
  ['close', 'after'],
  ['unmount', 'before'],
  ['unmount', 'after'],
] as const)('sends no Escape after a %s when the copy settled %s it', async (leave, settled) => {
  const menu = setup();
  const settle = menu.copy();
  if (settled === 'before') await settle();
  menu[leave]();
  if (settled === 'after') await settle();
  act(() => vi.advanceTimersByTime(1_000));
  expect(escape).not.toHaveBeenCalled();
});
