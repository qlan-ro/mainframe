// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { useUiPrefs, isSessionPanelSectionOpen, SIDEBAR_DEFAULT_WIDTH } from '../ui-prefs';

const STORAGE_KEY = 'mf:ui-prefs';

// The persisted-payload migrations live in ui-prefs-migration.test.ts and
// ui-prefs-migration-v8.test.ts.

beforeEach(() => {
  localStorage.clear();
  // Reset store to declared defaults between tests.
  useUiPrefs.setState({
    sidebarVisible: true,
    sidebarWidth: SIDEBAR_DEFAULT_WIDTH,
    sidebarView: 'chats',
    dontWarnOnTuningChange: false,
    sessionPanelOpen: true,
    sessionPanelSections: {},
    dialogSizes: {},
  });
});

describe('isSessionPanelSectionOpen', () => {
  it('applies the per-section defaults when nothing is recorded', () => {
    expect(isSessionPanelSectionOpen({}, 'plan')).toBe(false);
    expect(isSessionPanelSectionOpen({}, 'context')).toBe(true);
  });

  it('returns the recorded value when present', () => {
    expect(isSessionPanelSectionOpen({ plan: true }, 'plan')).toBe(true);
    expect(isSessionPanelSectionOpen({ context: false }, 'context')).toBe(false);
  });
});

describe('D8: the session panel open bit is ONE boolean for the whole panel', () => {
  it('toggleSessionPanel flips the single bit', () => {
    useUiPrefs.getState().toggleSessionPanel();
    expect(useUiPrefs.getState().sessionPanelOpen).toBe(false);
    useUiPrefs.getState().toggleSessionPanel();
    expect(useUiPrefs.getState().sessionPanelOpen).toBe(true);
  });

  it('persists the bit to localStorage', () => {
    useUiPrefs.getState().setSessionPanelOpen(false);
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(parsed.state.sessionPanelOpen).toBe(false);
  });
});

describe('D4: sidebarView — which list the nav rail selects', () => {
  it('setSidebarView switches the sidebar and persists it', () => {
    useUiPrefs.getState().setSidebarView('tasks');
    expect(useUiPrefs.getState().sidebarView).toBe('tasks');
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(parsed.state.sidebarView).toBe('tasks');
  });
});

describe('session-card section actions', () => {
  it('toggleSessionPanelSection opens a collapsed section and closes it again', () => {
    useUiPrefs.getState().toggleSessionPanelSection('plan');
    expect(useUiPrefs.getState().sessionPanelSections.plan).toBe(true);
    useUiPrefs.getState().toggleSessionPanelSection('plan');
    expect(useUiPrefs.getState().sessionPanelSections.plan).toBe(false);
  });

  it('toggleSessionPanelSection closes Context first — it defaults to open', () => {
    useUiPrefs.getState().toggleSessionPanelSection('context');
    expect(useUiPrefs.getState().sessionPanelSections.context).toBe(false);
  });

  it('persists the map to localStorage', () => {
    useUiPrefs.getState().toggleSessionPanelSection('plan');
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(parsed.state.sessionPanelSections).toEqual({ plan: true });
  });
});

describe('useUiPrefs actions', () => {
  it('setSidebarWidth stores a clamped width', () => {
    useUiPrefs.getState().setSidebarWidth(99999);
    // clampSidebarWidth caps at the v2 sidebar's SIDEBAR_MAX_WIDTH (480).
    expect(useUiPrefs.getState().sidebarWidth).toBe(480);
  });

  it('dismissTuningChangeWarning persists the flag, not just in-memory state', () => {
    useUiPrefs.getState().dismissTuningChangeWarning();
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(parsed.state.dontWarnOnTuningChange).toBe(true);
  });

  it('setDialogSize writes under the dialog key and leaves siblings alone', () => {
    useUiPrefs.getState().setDialogSize('settings', { width: 900, height: 700 });
    expect(useUiPrefs.getState().dialogSizes).toEqual({ settings: { width: 900, height: 700 } });
    useUiPrefs.getState().setDialogSize('review', { width: 1200, height: 880 });
    expect(useUiPrefs.getState().dialogSizes).toEqual({
      settings: { width: 900, height: 700 },
      review: { width: 1200, height: 880 },
    });
  });

  it('setDialogSize persists the size to localStorage, not just in-memory state', () => {
    useUiPrefs.getState().setDialogSize('settings', { width: 900, height: 700 });
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(parsed.state.dialogSizes).toEqual({ settings: { width: 900, height: 700 } });
  });
});

describe('ui-prefs — session panel sections', () => {
  it('turns a section off and on again', () => {
    const { setSessionPanelSectionShown } = useUiPrefs.getState();
    setSessionPanelSectionShown('launch', false);
    setSessionPanelSectionShown('launch', false);
    expect(useUiPrefs.getState().sessionPanelHiddenSections).toEqual(['launch']);
    setSessionPanelSectionShown('launch', true);
    expect(useUiPrefs.getState().sessionPanelHiddenSections).toEqual([]);
  });

  it('drops keys it does not know from a stored list', async () => {
    localStorage.setItem(
      'mf:ui-prefs',
      JSON.stringify({ state: { sessionPanelHiddenSections: ['tasks', 'gone'] }, version: 8 }),
    );
    await useUiPrefs.persist.rehydrate();
    expect(useUiPrefs.getState().sessionPanelHiddenSections).toEqual(['tasks']);
    useUiPrefs.setState({ sessionPanelHiddenSections: [] });
  });
});
