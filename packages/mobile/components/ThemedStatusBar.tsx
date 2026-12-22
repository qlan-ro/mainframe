import { useEffect } from 'react';
import { AppState, StatusBar } from 'react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';
import { useStatusBarOverrides } from '../store/status-bar';

/**
 * Sets the status bar style imperatively: RN's `<StatusBar>` only writes to native when its
 * cached JS value changes, so it never repairs a style changed by system screens or by iOS
 * snapshotting both appearances while the app is in the background. A visible override,
 * such as the image viewer's dark backdrop, wins over the theme until it is dismissed.
 */
export function ThemedStatusBar() {
  const { theme } = useUniwind();
  const override = useStatusBarOverrides((s) => s.stack.at(-1)?.style);
  const themed = (theme === 'dark' ? MV_DARK : MV_LIGHT).statusLight ? 'light-content' : 'dark-content';
  const barStyle = override ?? themed;

  useEffect(() => {
    StatusBar.setBarStyle(barStyle, true);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') StatusBar.setBarStyle(barStyle, false);
    });
    return () => subscription.remove();
  }, [barStyle]);

  return null;
}
