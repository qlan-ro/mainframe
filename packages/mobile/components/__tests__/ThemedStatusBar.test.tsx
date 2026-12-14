import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { StatusBar } from 'react-native';
import { AppState } from '../../vitest.rn-mock';

const { theme } = vi.hoisted(() => ({ theme: { value: 'light' } }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: theme.value }) }));

import { ThemedStatusBar } from '../ThemedStatusBar';

describe('ThemedStatusBar', () => {
  beforeEach(() => {
    theme.value = 'light';
    vi.restoreAllMocks();
  });

  it.each([
    { name: 'light theme gets dark icons', scheme: 'light', expected: 'dark-content' },
    { name: 'dark theme gets light icons', scheme: 'dark', expected: 'light-content' },
  ])('$name', ({ scheme, expected }) => {
    theme.value = scheme;
    const setBarStyle = vi.spyOn(StatusBar, 'setBarStyle');
    render(<ThemedStatusBar />);
    expect(setBarStyle).toHaveBeenLastCalledWith(expected, expect.any(Boolean));
  });

  it('follows a theme change', () => {
    const setBarStyle = vi.spyOn(StatusBar, 'setBarStyle');
    const { rerender } = render(<ThemedStatusBar />);
    theme.value = 'dark';
    rerender(<ThemedStatusBar />);
    expect(setBarStyle).toHaveBeenLastCalledWith('light-content', expect.any(Boolean));
  });

  it('re-applies the theme style when the app becomes active again, after native drift', () => {
    const setBarStyle = vi.spyOn(StatusBar, 'setBarStyle');
    render(<ThemedStatusBar />);
    setBarStyle.mockClear();
    act(() => AppState.emit('inactive'));
    expect(setBarStyle).not.toHaveBeenCalled();
    act(() => AppState.emit('active'));
    expect(setBarStyle).toHaveBeenCalledWith('dark-content', false);
  });

  it('stops listening after unmount', () => {
    const setBarStyle = vi.spyOn(StatusBar, 'setBarStyle');
    const { unmount } = render(<ThemedStatusBar />);
    unmount();
    setBarStyle.mockClear();
    act(() => AppState.emit('active'));
    expect(setBarStyle).not.toHaveBeenCalled();
  });
});
