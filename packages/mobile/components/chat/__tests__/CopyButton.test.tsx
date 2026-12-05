import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Check: () => Icon({ testID: 'icon-check' }), Copy: () => Icon({ testID: 'icon-copy' }) };
});
const setStringAsync = vi.fn().mockResolvedValue(undefined);
vi.mock('expo-clipboard', () => ({ setStringAsync: (...args: unknown[]) => setStringAsync(...args) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));
vi.mock('react-native-reanimated', () => ({
  default: {
    View: ({ testID, children }: { testID?: string; children?: React.ReactNode }) =>
      React.createElement('div', { 'data-testid': testID }, children),
  },
  useSharedValue: (v: number) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withTiming: (v: number) => v,
  withRepeat: (v: number) => v,
  Easing: { linear: (v: number) => v },
}));

import { CopyButton } from '../CopyButton';

describe('CopyButton', () => {
  beforeEach(() => {
    setStringAsync.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the "Copy" label before it is pressed', () => {
    const { getByText } = render(<CopyButton text="hello world" />);

    expect(getByText('Copy')).toBeTruthy();
  });

  it('writes the exact text to the clipboard when pressed', () => {
    const { getByTestId } = render(<CopyButton text="the exact clipboard payload" />);

    fireEvent.click(getByTestId('message-copy'));

    expect(setStringAsync).toHaveBeenCalledTimes(1);
    expect(setStringAsync).toHaveBeenCalledWith('the exact clipboard payload');
  });

  it('flips the label to "Copied" after pressing', () => {
    const { getByTestId, getByText, queryByText } = render(<CopyButton text="hello world" />);

    fireEvent.click(getByTestId('message-copy'));

    expect(getByText('Copied')).toBeTruthy();
    expect(queryByText('Copy')).toBeNull();
  });

  it('reverts to "Copy" 1500ms after the press', () => {
    const { getByTestId, getByText, queryByText } = render(<CopyButton text="hello world" />);

    fireEvent.click(getByTestId('message-copy'));
    expect(getByText('Copied')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(1500);
    });

    expect(getByText('Copy')).toBeTruthy();
    expect(queryByText('Copied')).toBeNull();
  });

  it('hides the label entirely in the icon variant', () => {
    const { getByTestId, queryByText } = render(
      <CopyButton text="hello world" variant="icon" testID="mf-tool-card-copy" />,
    );

    expect(getByTestId('mf-tool-card-copy')).toBeTruthy();
    expect(queryByText('Copy')).toBeNull();
  });
});
