// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ExecutionMode } from '@qlan-ro/mainframe-types';
import { resetNewThreadDraft } from '@/features/sessions/new-thread/reset-new-thread-draft';
import { useUnattendedGuard } from '../use-unattended-confirm';

/** A permissions control on the guard. Chats that said yes are remembered for the life of the app: use fresh ids. */
function renderControl(initialChat: string | null, current: ExecutionMode = 'default') {
  const setMode = vi.fn();
  const { result, rerender } = renderHook(({ chatId }) => useUnattendedGuard(chatId), {
    initialProps: { chatId: initialChat },
  });
  return {
    setMode,
    pick: (next: ExecutionMode) => act(() => result.current.run(next, current, () => setMode(next))),
    confirm: () => act(() => result.current.confirm()),
    cancel: () => act(() => result.current.cancel()),
    asking: () => result.current.open,
    showChat: (chatId: string) => rerender({ chatId }),
  };
}

describe('useUnattendedGuard (C13)', () => {
  it.each<[ExecutionMode, ExecutionMode]>([
    ['default', 'acceptEdits'],
    ['yolo', 'yolo'],
  ])('%s to %s applies at once', (current, next) => {
    const control = renderControl('chat-plain', current);
    control.pick(next);
    expect(control.setMode).toHaveBeenCalledExactlyOnceWith(next);
    expect(control.asking()).toBe(false);
  });

  it('asks before Unattended until the chat has said yes once; another chat still asks', () => {
    const control = renderControl('chat-ask');
    control.pick('yolo');
    expect(control.asking()).toBe(true);
    control.cancel();
    expect(control.asking()).toBe(false);

    control.pick('yolo');
    expect(control.asking()).toBe(true);
    expect(control.setMode).not.toHaveBeenCalled();
    control.confirm();
    expect(control.setMode).toHaveBeenCalledExactlyOnceWith('yolo');
    expect(control.asking()).toBe(false);

    control.pick('yolo');
    expect(control.setMode).toHaveBeenCalledTimes(2);
    expect(control.asking()).toBe(false);

    const other = renderControl('chat-other');
    other.pick('yolo');
    expect(other.asking()).toBe(true);
  });

  it('asks every time without a chat to remember the answer for', () => {
    const control = renderControl(null);
    control.pick('yolo');
    control.confirm();
    expect(control.setMode).toHaveBeenCalledExactlyOnceWith('yolo');
    control.pick('yolo');
    expect(control.asking()).toBe(true);
  });

  it('drops the question when the chat changes, and does not reopen it on the way back', () => {
    const control = renderControl('chat-left');
    control.pick('yolo');
    control.showChat('chat-elsewhere');
    control.showChat('chat-left');
    expect(control.asking()).toBe(false);
    control.confirm();
    expect(control.setMode).not.toHaveBeenCalled();
  });
});

it('asks again after the new session slot is reused', () => {
  const slot = '__LOCALID_reused';
  const first = renderControl(slot);
  first.pick('yolo');
  first.confirm();
  act(() => resetNewThreadDraft(slot));
  const next = renderControl(slot);
  next.pick('yolo');
  expect(next.asking()).toBe(true);
  expect(next.setMode).not.toHaveBeenCalled();
});
