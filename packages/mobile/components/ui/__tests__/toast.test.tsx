import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { ToastHost } from '../toast';
import { useToastStore, showToast } from '../../../store/toast';

describe('ToastHost', () => {
  beforeEach(() => {
    useToastStore.setState({ message: null, nonce: 0 });
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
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
});
