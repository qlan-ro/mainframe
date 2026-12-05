import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Terminal: Icon, Check: Icon, Copy: Icon };
});
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));
vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({
    testID,
    style,
    children,
  }: {
    testID?: string;
    style?: unknown;
    children?: React.ReactNode;
  }) => {
    const flat = Array.isArray(style) ? Object.assign({}, ...style) : style;
    return React.createElement('div', { 'data-testid': testID, style: flat }, children);
  };
  return {
    default: { View: AnimatedView },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (v: number) => v,
    withRepeat: (v: number) => v,
    Easing: { linear: (v: number) => v },
  };
});
vi.mock('../../../../lib/api', () => ({ getToolResultContent: vi.fn() }));

import { BashCard } from '../BashCard';

const outputLines = Array.from({ length: 9 }, (_, i) => `line ${i + 1}`).join('\n');

describe('BashCard', () => {
  it('shows the output body expanded by default (VBashCard spec — no collapse)', () => {
    const { getByText } = render(<BashCard args={{ command: 'ls -la' }} result={outputLines} />);

    expect(getByText('line 1')).toBeTruthy();
  });

  it('shows only the first 6 output lines and a "Show N more" toggle', () => {
    const { getByText, queryByText } = render(<BashCard args={{ command: 'ls -la' }} result={outputLines} />);

    expect(getByText('line 1')).toBeTruthy();
    expect(getByText('line 6')).toBeTruthy();
    expect(queryByText('line 7')).toBeNull();
    expect(getByText('Show 3 more ⌄')).toBeTruthy();
  });

  it('reveals the remaining lines when "Show more" is pressed', () => {
    const { getByTestId, getByText, queryByTestId } = render(
      <BashCard args={{ command: 'ls -la' }} result={outputLines} />,
    );

    fireEvent.click(getByTestId('mf-bash-expand'));

    expect(getByText('line 7')).toBeTruthy();
    expect(getByText('line 9')).toBeTruthy();
    expect(queryByTestId('mf-bash-expand')).toBeNull();
  });

  it('truncates a long command in the header with an ellipsis', () => {
    const longCommand = 'x'.repeat(90);
    const { getByText } = render(<BashCard args={{ command: longCommand }} />);

    expect(getByText(`${'x'.repeat(80)}…`)).toBeTruthy();
  });

  it('does not show a "Show more" toggle when output fits within the collapsed line limit', () => {
    const { queryByText } = render(<BashCard args={{ command: 'echo hi' }} result={'only one line'} />);

    expect(queryByText(/Show \d+ more/)).toBeNull();
  });

  it('shows no output body while pending (no result yet)', () => {
    const { queryByText } = render(<BashCard args={{ command: 'ls -la' }} />);

    expect(queryByText('$ ls -la')).toBeNull();
  });

  it('renders output lines inside a horizontally scrollable, non-wrapping pane', () => {
    const { getByTestId, getByText } = render(<BashCard args={{ command: 'ls -la' }} result={outputLines} />);

    const scroll = getByTestId('mf-bash-output-scroll');
    expect(scroll.getAttribute('data-horizontal')).toBe('true');
    expect(scroll.contains(getByText('line 1'))).toBe(true);
  });
});
