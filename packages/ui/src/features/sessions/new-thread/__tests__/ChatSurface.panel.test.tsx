import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { ChatSurface, onSurfaceIntent, shortcutAction, state, useFindInChatStore } from './chat-surface-fixture';

describe('ChatSurface panel and Find', () => {
  it('mounts the session panel over the thread, handed the panel state', () => {
    render(<ChatSurface />);

    const panel = screen.getByTestId('session-panel-root');
    expect(panel).toBeInTheDocument();
    // jsdom reports a 0px host, under even the rail band — the pre-measurement
    // width derives `hidden` so nothing flashes before the first real measure.
    expect(panel).toHaveAttribute('data-mode', 'hidden');
  });

  it('observes the whole column, so the workspace beside it shrinks what the panel measures (W6)', () => {
    const { container } = render(<ChatSurface />);

    const column = container.querySelector('[data-chat-column]') as HTMLElement;
    expect(state.observed).toEqual([column]);
    expect(column.contains(screen.getByTestId('chat-thread'))).toBe(true);
    expect(column.contains(screen.getByTestId('session-panel-root'))).toBe(true);
  });

  it('does not mount the session panel in the first-run branch', () => {
    state.projects = [];
    state.listed = true;
    render(<ChatSurface />);

    expect(screen.queryByTestId('session-panel-root')).toBeNull();
    expect(state.observed).toHaveLength(0);
  });

  it('does not mount the session panel while initialization is pending', () => {
    state.initialization = { status: 'initializing' };
    render(<ChatSurface />);

    expect(screen.queryByTestId('session-panel-root')).toBeNull();
  });

  it('does not mount the session panel on an initialization error', () => {
    state.initialization = { status: 'error', retry: vi.fn(async () => undefined) };
    render(<ChatSurface />);

    expect(screen.queryByTestId('session-panel-root')).toBeNull();
  });

  it('reveals the column before opening Find', () => {
    render(<ChatSurface />);
    const before = vi.fn();
    const unsubscribe = onSurfaceIntent((intent) => {
      if (intent.type === 'activate-surface' && intent.surface === 'chat') {
        before(useFindInChatStore.getState().isOpen);
      }
    });
    try {
      act(() => shortcutAction('chat.find')?.(0));
      expect(before).toHaveBeenCalledWith(false);
      expect(screen.getByTestId('thread-find-input')).toHaveFocus();
    } finally {
      unsubscribe();
      act(() => useFindInChatStore.getState().close());
    }
  });
});
