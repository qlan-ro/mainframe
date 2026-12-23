import { AppState } from 'react-native';
import type { Visibility } from '@qlan-ro/mainframe-client-core/api/shared-bot-poller';

export const appVisibility: Visibility = {
  hidden: () => AppState.currentState === 'background',
  onShow(shown) {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') shown();
    });
    return () => subscription.remove();
  },
};
