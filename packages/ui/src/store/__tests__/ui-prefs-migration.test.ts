// @vitest-environment jsdom
/**
 * ui-prefs — persisted-payload migrations, split out of ui-prefs.test.ts to
 * keep both files under the 300-line cap. Every case seeds localStorage with an
 * old-version payload and rehydrates a fresh module.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const STORAGE_KEY = 'mf:ui-prefs';

/** Fresh module + fresh initial state, hydrated from whatever is in localStorage right now. */
async function reloadStore() {
  vi.resetModules();
  const mod = await import('../ui-prefs');
  await mod.useUiPrefs.persist.rehydrate();
  return mod.useUiPrefs;
}

beforeEach(() => {
  localStorage.clear();
});

describe('useUiPrefs v4 → v5 migration', () => {
  it('turns the Activity/Launch section bits and the card collapse into panel bits', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: {
          sidebarWidth: 300,
          sessionPanelSections: { activity: true, launch: false, plan: true },
          sessionPanelCollapsed: true,
        },
        version: 4,
      }),
    );
    const fresh = await reloadStore();
    // Proves hydration actually ran, so the next assertions aren't vacuous.
    expect(fresh.getState().sidebarWidth).toBe(300);
    // D8 (v8): the per-card map collapses to one boolean, open because 'activity' was open.
    expect(fresh.getState().sessionPanelOpen).toBe(true);
    // Only the session card's own sections survive in the sections map.
    expect(fresh.getState().sessionPanelSections).toEqual({ plan: true });
    const state = fresh.getState() as unknown as Record<string, unknown>;
    expect(state.sessionPanelCollapsed).toBeUndefined();
    // ...and the retired key is not written back out on the next persist.
    fresh.getState().setSidebarWidth(320);
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(parsed.state.sessionPanelCollapsed).toBeUndefined();
    expect(parsed.state.sessionPanelOpen).toBe(true);
  });

  it('leaves the session card open when the old payload was not collapsed', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: { sidebarWidth: 300, sessionPanelSections: { context: false }, sessionPanelCollapsed: false },
        version: 4,
      }),
    );
    const fresh = await reloadStore();
    expect(fresh.getState().sidebarWidth).toBe(300);
    // No card was ever marked closed, so the v8 collapse opens the panel
    // (the session card's old default was open).
    expect(fresh.getState().sessionPanelOpen).toBe(true);
    expect(fresh.getState().sessionPanelSections).toEqual({ context: false });
  });

  it('a v5 payload still collapses through to the v8 boolean bit (v5 is no longer terminal)', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: { sidebarWidth: 300, sessionPanelOpen: { tasks: true, session: false }, sessionPanelSections: {} },
        version: 5,
      }),
    );
    const fresh = await reloadStore();
    // tasks was open, so the v8 collapse opens the panel even though session was closed.
    expect(fresh.getState().sessionPanelOpen).toBe(true);
  });
});

describe('useUiPrefs v1 → v2 migration', () => {
  it('carries a v1 launch section bit through to the launch PANEL bit', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: { sidebarVisible: false, sessionPanelSections: { launch: true } },
        version: 1,
      }),
    );
    const fresh = await reloadStore();
    expect(fresh.getState().sidebarVisible).toBe(false);
    // D8 (v8): the per-card map collapses to one boolean, open because 'launch' was open.
    expect(fresh.getState().sessionPanelOpen).toBe(true);
    expect(fresh.getState().sessionPanelSections).toEqual({});
  });
});

describe('useUiPrefs rehydration: dontWarnOnTuningChange', () => {
  it('fills the default when a legacy payload predates the key', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { sidebarWidth: 300 }, version: 1 }));
    const fresh = await reloadStore();
    // Proves hydration actually ran, so the next assertion isn't vacuous.
    expect(fresh.getState().sidebarWidth).toBe(300);
    expect(fresh.getState().dontWarnOnTuningChange).toBe(false);
  });

  it('a persisted true survives a reload', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: { sidebarWidth: 300, dontWarnOnTuningChange: true },
        version: 1,
      }),
    );
    const fresh = await reloadStore();
    expect(fresh.getState().dontWarnOnTuningChange).toBe(true);
  });
});
