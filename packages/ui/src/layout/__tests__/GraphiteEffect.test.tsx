import { act, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { useTheme } from '@/store/theme';
import { GraphiteEffect } from '../GraphiteEffect';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/host/detect', () => ({ isTauriRuntime: () => true }));
vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));

afterEach(() => {
  useTheme.setState({ graphite: false });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('bounds Graphite to the measured column and removes it when transparency is reduced', async () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => media);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 316, 800));
  useTheme.setState({ graphite: true, uiScale: 'normal' });
  render(
    <>
      <div data-window-sidebar />
      <GraphiteEffect />
    </>,
  );
  await waitFor(() => expect(document.documentElement).toHaveAttribute('data-graphite'));
  expect(invoke).toHaveBeenCalledWith('set_sidebar_material', { width: 316, dark: false });
  act(() => {
    media.matches = true;
    media.dispatchEvent(new Event('change'));
  });
  expect(document.documentElement).not.toHaveAttribute('data-graphite');
  expect(invoke).toHaveBeenLastCalledWith('set_sidebar_material', { width: 0, dark: false });
});
