import { useEffect } from 'react';
import { colorScheme } from 'nativewind';
import { useSettingsStore } from '../store/settings';

/**
 * Pins the NativeWind color scheme for a dev-gallery page so each artboard page
 * is a deterministic light/dark reference, independent of the persisted app
 * appearance. Restores the user's setting on unmount.
 */
export function useForceColorScheme(scheme: 'light' | 'dark') {
  useEffect(() => {
    colorScheme.set(scheme);
    return () => colorScheme.set(useSettingsStore.getState().appearance);
  }, [scheme]);
}
