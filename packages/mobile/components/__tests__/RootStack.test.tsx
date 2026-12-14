import type { ReactNode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

type Options = Record<string, unknown>;
const { theme, screens } = vi.hoisted(() => ({
  theme: { value: 'light' },
  screens: new Map<string, Options>(),
}));
// The native stack is the boundary: each screen's resolved options are what react-native-screens receives.
vi.mock('expo-router', async () => {
  const { Children, isValidElement } = await import('react');
  type ScreenProps = { name: string; options?: Options };
  const Screen = (_: ScreenProps) => null;
  const Stack = ({ screenOptions, children }: { screenOptions?: Options; children?: ReactNode }) => {
    screens.clear();
    Children.forEach(children, (child) => {
      if (isValidElement<ScreenProps>(child)) {
        screens.set(child.props.name, { ...screenOptions, ...child.props.options });
      }
    });
    return null;
  };
  Stack.Screen = Screen;
  return { Stack };
});
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: theme.value }) }));

import { RootStack } from '../RootStack';

describe('RootStack', () => {
  // iOS asks the top native stack screen for the status bar; without a style it follows the iOS appearance.
  it.each([
    { name: 'light app theme gets dark icons on every screen', scheme: 'light', expected: 'dark' },
    { name: 'dark app theme gets light icons on every screen, whatever iOS uses', scheme: 'dark', expected: 'light' },
  ])('$name', ({ scheme, expected }) => {
    theme.value = scheme;
    render(<RootStack />);
    expect(screens.size).toBeGreaterThan(0);
    for (const [name, options] of screens) {
      expect({ name, statusBarStyle: options.statusBarStyle }).toEqual({ name, statusBarStyle: expected });
    }
  });
});
