// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { setZoomMock } = vi.hoisted(() => ({ setZoomMock: vi.fn() }));
vi.mock('@/lib/host', () => ({ getHost: () => ({ setZoom: setZoomMock }) }));

// The theme store reads localStorage at import, so each case seeds storage and then imports.
beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  setZoomMock.mockClear();
  Reflect.deleteProperty(window, 'matchMedia');
  document.documentElement.className = '';
});

function installMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches })) });
}

const theme = async () => (await import('../theme')).useTheme;

describe('stored preferences', () => {
  it.each([
    ['dark', false, 'dark'],
    ['system', true, 'dark'],
  ] as const)(
    'a stored %s with a dark OS %s resolves to %s and applies the dark class',
    async (mode, dark, resolvedMode) => {
      installMatchMedia(dark);
      localStorage.setItem('mf-theme', mode);
      document.documentElement.setAttribute('data-scheme', 'ocean');
      expect((await theme()).getState()).toMatchObject({ mode, resolvedMode });
      (await import('../theme')).applyStoredTheme();
      expect(document.documentElement.classList.contains('dark')).toBe(true);
      expect(document.documentElement.hasAttribute('data-scheme')).toBe(false);
    },
  );

  it.each([
    ['dark', false],
    ['system', true],
  ] as const)('setMode(%s) persists and resolves to dark', async (mode, dark) => {
    installMatchMedia(dark);
    localStorage.setItem('mf-theme', 'light');
    const t = await theme();
    t.getState().setMode(mode);
    expect(t.getState()).toMatchObject({ mode, resolvedMode: 'dark' });
    expect(localStorage.getItem('mf-theme')).toBe(mode);
  });

  it('reads unknown stored values as System mode and the normal scale', async () => {
    localStorage.setItem('mf-theme', 'purple');
    localStorage.setItem('mf-ui-scale', 'gigantic');
    expect((await theme()).getState()).toMatchObject({ mode: 'system', resolvedMode: 'light', uiScale: 'normal' });
  });

  it('follows operating-system changes only in System mode', async () => {
    const t = await theme();
    t.getState().syncSystemMode(true);
    expect(t.getState().resolvedMode).toBe('dark');
    t.getState().setMode('light');
    t.getState().syncSystemMode(true);
    expect(t.getState()).toMatchObject({ mode: 'light', resolvedMode: 'light' });
  });
});

describe('temporary appearance toggle', () => {
  it.each([
    { mode: 'system', matchesDark: true, appearance: 'light' },
    { mode: 'light', matchesDark: false, appearance: 'dark' },
    { mode: 'dark', matchesDark: false, appearance: 'light' },
  ] as const)('preserves the saved $mode preference', async ({ mode, matchesDark, appearance }) => {
    installMatchMedia(matchesDark);
    localStorage.setItem('mf-theme', mode);
    const t = await theme();
    t.getState().toggle();
    expect(t.getState()).toMatchObject({ mode, resolvedMode: appearance });
    expect(localStorage.getItem('mf-theme')).toBe(mode);
  });

  it('flips on repeated toggles and is gone after a restart when the preference defaults to System', async () => {
    const t = await theme();
    t.getState().toggle();
    expect(t.getState()).toMatchObject({ mode: 'system', resolvedMode: 'dark' });
    expect(localStorage.getItem('mf-theme')).toBeNull();
    t.getState().toggle();
    expect(t.getState().resolvedMode).toBe('light');
    t.getState().toggle();
    vi.resetModules();
    expect((await theme()).getState()).toMatchObject({ mode: 'system', resolvedMode: 'light' });
  });

  it('clears the override when a preference is selected', async () => {
    const t = await theme();
    t.getState().setMode('light');
    t.getState().toggle();
    expect(t.getState()).toMatchObject({ mode: 'light', resolvedMode: 'dark' });
    t.getState().setMode('light');
    expect(t.getState()).toMatchObject({ mode: 'light', resolvedMode: 'light' });
  });
});

describe('uiScale', () => {
  it('reads a stored scale, persists a chosen one, and applies it as the host zoom', async () => {
    localStorage.setItem('mf-ui-scale', 'compact');
    const { useTheme, applyStoredScale, UI_SCALE_FACTORS } = await import('../theme');
    expect(useTheme.getState().uiScale).toBe('compact');
    useTheme.getState().setUiScale('large');
    expect(useTheme.getState().uiScale).toBe('large');
    expect(localStorage.getItem('mf-ui-scale')).toBe('large');
    applyStoredScale();
    expect(setZoomMock).toHaveBeenCalledWith(UI_SCALE_FACTORS.large);
  });
});
