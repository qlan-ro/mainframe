/**
 * deriveLaunchRunControl — the toolbar run/stop button's state derivation.
 *
 * The control must reflect the ACTUAL running state of the scope, not just the
 * selected config: a config started outside the toolbar (boot reconcile, the
 * Run-surface add-menu, or after the user re-selected a different row) must
 * still surface its Stop control here. This is the fix for todo #206 —
 * "stop button missing / doubled green ▶": the button was deriving `running`
 * from the selected config alone, so a running non-selected config left the
 * button a green Play (no Stop, and a second green ▶ beside the Run-surface
 * glyph).
 */
import { describe, it, expect } from 'vitest';
import { isLaunchStatusLive } from '../derive-launch-control';

// The Run-surface tab strip and the toolbar picker row both need the same
// "is this config live?" check per-config (todo #206 part 2). Reuse this rather
// than re-hardcoding the running/starting literals.
describe('isLaunchStatusLive', () => {
  it('running and starting are live', () => {
    expect(isLaunchStatusLive('running')).toBe(true);
    expect(isLaunchStatusLive('starting')).toBe(true);
  });

  it('stopped / failed / undefined are not live', () => {
    expect(isLaunchStatusLive('stopped')).toBe(false);
    expect(isLaunchStatusLive('failed')).toBe(false);
    expect(isLaunchStatusLive(undefined)).toBe(false);
  });
});
