import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { askForPush, pushPermission, type PushPermission } from '../lib/push-registration';

/** Read again whenever the screen or the app comes back: the system's settings can change it. */
export function usePushPermission() {
  const [permission, setPermission] = useState<PushPermission>();
  useFocusEffect(
    useCallback(() => {
      let latest = 0;
      async function check() {
        const read = ++latest;
        const now = await pushPermission().catch(() => undefined);
        if (read === latest) setPermission(now);
      }
      void check();
      const listener = AppState.addEventListener('change', (state) => {
        if (state === 'active') void check();
      });
      return () => {
        latest++;
        listener.remove();
      };
    }, []),
  );
  const ask = async () => {
    const answer = await askForPush().catch(() => undefined);
    if (answer) setPermission(answer);
  };
  return { permission, ask };
}
