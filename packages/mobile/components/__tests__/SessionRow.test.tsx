import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Archive: Icon, Timer: Icon, ChevronRight: Icon, Lock: Icon, Server: Icon };
});
vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({ testID, children }: { testID?: string; children?: React.ReactNode }) =>
    React.createElement('div', { 'data-testid': testID }, children);
  return {
    default: { View: AnimatedView },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (v: number) => v,
    withRepeat: (v: number) => v,
    Easing: { linear: (v: number) => v },
  };
});
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const TouchableOpacity = ({
    children,
    testID,
    onPress,
    onLongPress,
  }: {
    children?: React.ReactNode;
    testID?: string;
    onPress?: () => void;
    onLongPress?: () => void;
  }) => React.createElement('div', { 'data-testid': testID, onClick: onPress, onContextMenu: onLongPress }, children);
  return { ...actual, TouchableOpacity };
});
vi.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  default: React.forwardRef(({ children }: { children?: React.ReactNode }, _ref: unknown) =>
    React.createElement('div', null, children),
  ),
}));

import { SessionRow, type SessionRowVM } from '../SessionRow';

function baseSession(overrides: Partial<SessionRowVM> = {}): SessionRowVM {
  return {
    id: 's1',
    title: 'Fix login bug',
    adapter: 'claude',
    time: '2m',
    ...overrides,
  };
}

describe('SessionRow', () => {
  it('shows the amber "Needs you" status when attention is set', () => {
    const { getByTestId } = render(
      <SessionRow
        session={baseSession({ attention: true })}
        onPress={vi.fn()}
        onLongPress={vi.fn()}
        onArchive={vi.fn()}
      />,
    );
    const row = getByTestId('session-row-s1');
    expect(row.textContent).toContain('Needs you');
  });

  it('shows "Working" status when working is set without attention', () => {
    const { getByTestId } = render(
      <SessionRow
        session={baseSession({ working: true })}
        onPress={vi.fn()}
        onLongPress={vi.fn()}
        onArchive={vi.fn()}
      />,
    );
    expect(getByTestId('session-row-s1').textContent).toContain('Working');
  });

  it('names the project instead of the model when idle', () => {
    const { getByTestId } = render(
      <SessionRow
        session={baseSession({ project: 'Orchard', adapter: 'claude', model: 'Opus' })}
        onPress={vi.fn()}
        onLongPress={vi.fn()}
        onArchive={vi.fn()}
      />,
    );
    expect(getByTestId('session-row-s1').textContent).toContain('Orchard');
    expect(getByTestId('session-row-s1').textContent).not.toContain('Opus');
  });

  it('fires onPress when the row is pressed', () => {
    const onPress = vi.fn();
    const { getByTestId } = render(
      <SessionRow session={baseSession()} onPress={onPress} onLongPress={vi.fn()} onArchive={vi.fn()} />,
    );
    fireEvent.click(getByTestId('session-row-s1'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('renders the session title', () => {
    const { getByTestId } = render(
      <SessionRow
        session={baseSession({ title: 'Fix login bug' })}
        onPress={vi.fn()}
        onLongPress={vi.fn()}
        onArchive={vi.fn()}
      />,
    );
    expect(getByTestId('session-row-s1').textContent).toContain('Fix login bug');
  });
});
