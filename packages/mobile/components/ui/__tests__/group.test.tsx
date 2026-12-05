import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { ChevronRight: Icon };
});
vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({ testID, children }: { testID?: string; children?: React.ReactNode }) =>
    React.createElement('div', { 'data-testid': testID }, children);
  return {
    default: { View: AnimatedView },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (v: number) => v,
  };
});

import { Group, GroupRow } from '../group';

describe('Group', () => {
  it('renders the header text when provided', () => {
    const { getByTestId } = render(
      <Group header="Preferences">
        <></>
      </Group>,
    );
    expect(getByTestId('group-header').textContent).toBe('Preferences');
  });

  it('omits the header when not provided', () => {
    const { queryByTestId } = render(
      <Group>
        <></>
      </Group>,
    );
    expect(queryByTestId('group-header')).toBeNull();
  });

  it('renders the footer text when provided', () => {
    const { getByTestId } = render(
      <Group footer="Applies to this device only">
        <></>
      </Group>,
    );
    expect(getByTestId('group-footer').textContent).toBe('Applies to this device only');
  });

  it('omits the footer when not provided', () => {
    const { queryByTestId } = render(
      <Group>
        <></>
      </Group>,
    );
    expect(queryByTestId('group-footer')).toBeNull();
  });

  it('renders its children', () => {
    const { getByTestId } = render(
      <Group>
        <span data-testid="row-1">Row 1</span>
      </Group>,
    );
    expect(getByTestId('row-1').textContent).toBe('Row 1');
  });
});

describe('GroupRow', () => {
  it('fires onToggleChange with the flipped value when the toggle is pressed', () => {
    const onToggleChange = vi.fn();
    const { getByTestId } = render(
      <GroupRow label="Notifications" toggle toggleValue={false} onToggleChange={onToggleChange} />,
    );
    fireEvent.click(getByTestId('group-row-toggle'));
    expect(onToggleChange).toHaveBeenCalledWith(true);
  });

  it('fires onToggleChange with false when currently on', () => {
    const onToggleChange = vi.fn();
    const { getByTestId } = render(
      <GroupRow label="Notifications" toggle toggleValue={true} onToggleChange={onToggleChange} />,
    );
    fireEvent.click(getByTestId('group-row-toggle'));
    expect(onToggleChange).toHaveBeenCalledWith(false);
  });

  it('renders the row label', () => {
    const { getByTestId } = render(<GroupRow label="Dark mode" testID="row-dark" />);
    expect(getByTestId('row-dark').textContent).toBe('Dark mode');
  });

  it('renders the row value alongside the label', () => {
    const { getByTestId } = render(<GroupRow label="Version" value="2.0.0" testID="row-version" />);
    expect(getByTestId('row-version').textContent).toBe('Version2.0.0');
  });

  it('fires onPress when the row is pressed', () => {
    const onPress = vi.fn();
    const { getByTestId } = render(<GroupRow label="Sign out" onPress={onPress} testID="row-signout" />);
    fireEvent.click(getByTestId('row-signout'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
