import { act, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useTheme } from '@/store/theme';
import { GraphiteEffect } from '../GraphiteEffect';

vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));

afterEach(() => {
  resetHostForTesting();
  useTheme.setState({ graphite: false });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('bounds Graphite to the measured column and removes it when transparency is reduced', async () => {
  const setSidebarMaterial = vi.fn().mockResolvedValue(undefined);
  setHostForTesting(Object.assign(new FakeHostBridge(), { setSidebarMaterial }));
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
  expect(setSidebarMaterial).toHaveBeenCalledWith(316, false);
  act(() => {
    media.matches = true;
    media.dispatchEvent(new Event('change'));
  });
  expect(document.documentElement).not.toHaveAttribute('data-graphite');
  expect(setSidebarMaterial).toHaveBeenLastCalledWith(0, false);
});
