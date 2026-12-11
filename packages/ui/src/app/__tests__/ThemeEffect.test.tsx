import { beforeEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { ThemeEffect } from '../ThemeEffect';
import { useTheme, UI_SCALE_FACTORS } from '@/store/theme';

const { setZoom, setWindowTheme } = vi.hoisted(() => ({ setZoom: vi.fn(), setWindowTheme: vi.fn() }));
vi.mock('@/lib/host', () => ({ getHost: () => ({ setZoom, setWindowTheme }) }));

const listeners = new Set<(event: { matches: boolean }) => void>();

/** Sets what the operating system reports; a mounted ThemeEffect hears the change. */
function setSystemDark(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches,
      addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) =>
        listeners.delete(listener),
    }),
  });
  act(() => listeners.forEach((listener) => listener({ matches })));
}

const isDark = () => document.documentElement.classList.contains('dark');

beforeEach(() => {
  document.documentElement.className = '';
  vi.clearAllMocks();
  setSystemDark(false);
});

it.each([
  ['light', false],
  ['dark', true],
] as const)('applies a fixed %s mode and the zoom, whatever the operating system does', (mode, dark) => {
  useTheme.setState({ mode, resolvedMode: mode, uiScale: 'large' });
  render(<ThemeEffect />);
  for (const systemDark of [!dark, dark, !dark]) {
    setSystemDark(systemDark);
    expect(isDark()).toBe(dark);
  }
  expect(useTheme.getState()).toMatchObject({ mode, resolvedMode: mode });
  expect(setWindowTheme).toHaveBeenLastCalledWith(mode);
  expect(setZoom).toHaveBeenCalledWith(UI_SCALE_FACTORS.large);
});

it.each([false, true])('follows the system, also after a temporary toggle (initial dark: %s)', (initialDark) => {
  setSystemDark(initialDark);
  useTheme.getState().setMode('system');
  render(<ThemeEffect />);
  const expectDark = (dark: boolean) => {
    expect(isDark()).toBe(dark);
    expect(useTheme.getState()).toMatchObject({ mode: 'system', resolvedMode: dark ? 'dark' : 'light' });
    expect(setWindowTheme).toHaveBeenLastCalledWith(null);
  };

  expectDark(initialDark);
  setSystemDark(!initialDark);
  expectDark(!initialDark);
  setSystemDark(initialDark);
  expectDark(initialDark);

  act(() => useTheme.getState().toggle());
  expectDark(!initialDark);
  setSystemDark(!initialDark);
  expectDark(!initialDark);
  setSystemDark(initialDark);
  expectDark(initialDark);
});
