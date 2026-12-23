import type { Visibility } from '@qlan-ro/mainframe-client-core/api/shared-bot-poller';

export const windowVisibility: Visibility = {
  hidden: () => document.visibilityState === 'hidden',
  onShow(shown) {
    const changed = () => {
      if (document.visibilityState !== 'hidden') shown();
    };
    document.addEventListener('visibilitychange', changed);
    return () => document.removeEventListener('visibilitychange', changed);
  },
};
