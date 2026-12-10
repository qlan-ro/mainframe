// @vitest-environment jsdom
/**
 * panel-control-store — the session panel's transient per-column float state,
 * plus the togglePanel rule it shares with the persisted ui-prefs bit.
 *
 * D8: `overlayOpen` is keyed per column ('main' | 'zone:<id>') so two zones
 * never share a float; `sessionPanelOpen` itself lives in ui-prefs and is
 * shared across every column.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { usePanelControl, selectOverlayOpen, zoneColumnId } from '../panel-control-store';

beforeEach(() => {
  useUiPrefs.setState({ sessionPanelOpen: true });
  usePanelControl.setState({ overlayOpen: {} });
});

describe('overlayOpen — per-column independence', () => {
  it('setting one column floating leaves another column alone', () => {
    usePanelControl.getState().setOverlayOpen('main', true);
    expect(selectOverlayOpen('main')(usePanelControl.getState())).toBe(true);
    expect(selectOverlayOpen(zoneColumnId('a'))(usePanelControl.getState())).toBe(false);
  });
});

describe('togglePanel — the four-branch rule', () => {
  it("open + fits → closes the panel and clears this column's overlay", () => {
    useUiPrefs.setState({ sessionPanelOpen: true });
    usePanelControl.getState().setOverlayOpen('main', true); // stale float from an earlier narrow pass
    usePanelControl.getState().togglePanel('main', true);
    expect(useUiPrefs.getState().sessionPanelOpen).toBe(false);
    expect(selectOverlayOpen('main')(usePanelControl.getState())).toBe(false);
  });
});

describe('revealActivity', () => {
  it('opens a fitting column docked and bumps its reveal counter', () => {
    useUiPrefs.setState({ sessionPanelOpen: false });
    usePanelControl.setState({ fits: { main: true }, activityReveals: {} });
    usePanelControl.getState().revealActivity('main');
    expect(useUiPrefs.getState().sessionPanelOpen).toBe(true);
    expect(selectOverlayOpen('main')(usePanelControl.getState())).toBe(false);
    expect(usePanelControl.getState().activityReveals.main).toBe(1);
  });
  it('floats the panel on a column too narrow to dock it', () => {
    const zone = zoneColumnId('z');
    usePanelControl.setState({ fits: { [zone]: false }, activityReveals: {} });
    usePanelControl.getState().revealActivity(zone);
    usePanelControl.getState().revealActivity(zone);
    expect(selectOverlayOpen(zone)(usePanelControl.getState())).toBe(true);
    expect(usePanelControl.getState().activityReveals[zone]).toBe(2);
  });
  it('turns the Activity section back on when the viewer had hidden it', () => {
    useUiPrefs.setState({ sessionPanelOpen: false, sessionPanelHiddenSections: ['activity', 'launch'] });
    usePanelControl.setState({ fits: { main: true }, activityReveals: {} });
    usePanelControl.getState().revealActivity('main');
    expect(useUiPrefs.getState().sessionPanelHiddenSections).toEqual(['launch']);
  });
});
