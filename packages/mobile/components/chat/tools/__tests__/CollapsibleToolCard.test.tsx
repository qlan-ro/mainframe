import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Check: Icon, Copy: Icon };
});
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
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

import { CollapsibleToolCard } from '../CollapsibleToolCard';

describe('CollapsibleToolCard', () => {
  it('has no copy control while collapsed, even when copyText is provided', () => {
    const { queryByTestId } = render(
      <CollapsibleToolCard header={<span>Header</span>} copyText="the tool output">
        <span>Body</span>
      </CollapsibleToolCard>,
    );

    expect(queryByTestId('mf-tool-card-copy')).toBeNull();
  });

  it('shows the copy control once the header is pressed open', () => {
    const { getByTestId, queryByTestId } = render(
      <CollapsibleToolCard header={<span>Header</span>} copyText="the tool output">
        <span>Body</span>
      </CollapsibleToolCard>,
    );

    expect(queryByTestId('mf-tool-card-copy')).toBeNull();

    fireEvent.click(getByTestId('mf-tool-card-header'));

    expect(getByTestId('mf-tool-card-copy')).toBeTruthy();
  });

  it('hides the copy control again when collapsed back', () => {
    const { getByTestId, queryByTestId } = render(
      <CollapsibleToolCard header={<span>Header</span>} copyText="the tool output">
        <span>Body</span>
      </CollapsibleToolCard>,
    );

    fireEvent.click(getByTestId('mf-tool-card-header'));
    expect(getByTestId('mf-tool-card-copy')).toBeTruthy();

    fireEvent.click(getByTestId('mf-tool-card-header'));
    expect(queryByTestId('mf-tool-card-copy')).toBeNull();
  });

  it('never shows a copy control when copyText is not provided, even when open', () => {
    const { getByTestId, queryByTestId } = render(
      <CollapsibleToolCard header={<span>Header</span>}>
        <span>Body</span>
      </CollapsibleToolCard>,
    );

    fireEvent.click(getByTestId('mf-tool-card-header'));

    expect(queryByTestId('mf-tool-card-copy')).toBeNull();
  });
});
