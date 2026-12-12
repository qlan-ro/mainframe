import { useEffect } from 'react';
import { Uniwind } from 'uniwind';
import { useSettingsStore } from '../store/settings';

/**
 * Pins the NativeWind color scheme for a dev-gallery page so each artboard page
 * is a deterministic light/dark reference, independent of the persisted app
 * appearance. Restores the user's setting on unmount.
 */
export function useForceColorScheme(scheme: 'light' | 'dark') {
  useEffect(() => {
    Uniwind.setTheme(scheme);
    return () => Uniwind.setTheme(useSettingsStore.getState().appearance);
  }, [scheme]);
}
