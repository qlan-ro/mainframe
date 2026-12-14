import { useEffect } from 'react';
import { AppState, StatusBar } from 'react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';

/**
 * Sets the status bar style imperatively: RN's `<StatusBar>` only writes to native when its
 * cached JS value changes, so it never repairs a style changed by system screens or by iOS
 * snapshotting both appearances while the app is in the background.
 */
export function ThemedStatusBar() {
  const { theme } = useUniwind();
  const barStyle = (theme === 'dark' ? MV_DARK : MV_LIGHT).statusLight ? 'light-content' : 'dark-content';

  useEffect(() => {
    StatusBar.setBarStyle(barStyle, true);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') StatusBar.setBarStyle(barStyle, false);
    });
    return () => subscription.remove();
  }, [barStyle]);

  return null;
}
