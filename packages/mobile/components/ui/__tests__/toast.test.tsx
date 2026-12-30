import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { ToastHost } from '../toast';
import { useToastStore, showToast } from '../../../store/toast';
import { AccessibilityInfo, Keyboard } from '../../../vitest.rn-mock';

describe('ToastHost', () => {
  beforeEach(() => {
    useToastStore.setState(useToastStore.getInitialState(), true);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('offers each archive its own Undo even when another notice arrives', () => {
    const restored: string[] = [];
    const { getByText } = render(<ToastHost />);
    act(() => showToast('First archived', () => restored.push('First')));
    act(() => {
      vi.advanceTimersByTime(5500);
    });
    act(() => {
      showToast('Second archived', () => restored.push('Second'));
      showToast('Copied');
    });
    fireEvent.click(getByText('Undo'));
    expect(restored).toEqual(['First']);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    fireEvent.click(getByText('Undo'));
    expect(restored).toEqual(['First', 'Second']);
    expect(getByText('Copied')).toBeVisible();
  });

  it('renders nothing when no toast has been shown', () => {
    const { queryByTestId } = render(<ToastHost />);
    expect(queryByTestId('toast')).toBeNull();
  });

  it('renders the pill with the shown message', () => {
    const { getByTestId } = render(<ToastHost />);
    act(() => {
      showToast('Copied');
    });
    expect(getByTestId('toast').textContent).toBe('Copied');
  });

  it('auto-dismisses 1600ms after being shown', () => {
    const { queryByTestId } = render(<ToastHost />);
    act(() => {
      showToast('Copied');
    });
    expect(queryByTestId('toast')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(queryByTestId('toast')).toBeNull();
  });

  it('reads the message to a screen reader, and leaves a sentence on screen long enough to read', () => {
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const { queryByTestId } = render(<ToastHost />);
    const message = 'Couldn’t stop the sub-agent. Try again.';
    act(() => showToast(message));
    expect(announce).toHaveBeenCalledWith(message);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(queryByTestId('toast')).toBeTruthy();
  });

  it('restarts the dismiss timer when the same message is shown again', () => {
    const { queryByTestId } = render(<ToastHost />);
    act(() => {
      showToast('Copied');
    });

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(queryByTestId('toast')).toBeTruthy();

    act(() => {
      showToast('Copied');
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(queryByTestId('toast')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(queryByTestId('toast')).toBeNull();
  });

  it('stays above the keyboard while the user types', () => {
    const { getByTestId } = render(<ToastHost />);
    act(() => {
      Keyboard.emit('keyboardWillShow', { endCoordinates: { height: 336, screenY: 508 } });
      showToast('"Fictional review" · Done');
    });
    const overlay = getByTestId('toast').parentElement as HTMLElement;
    expect(parseFloat(overlay.style.bottom)).toBeGreaterThan(336);

    act(() => Keyboard.emit('keyboardWillHide'));
    expect(parseFloat(overlay.style.bottom)).toBeLessThan(336);
  });
});
