import type { Arrivals } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useArrival } from '@/lib/host/use-arrival';
import { openSessionOn } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';
import { useUiPrefs } from '@/store/ui-prefs';
import { takeTurn } from '../sessions/navigation-turn';
import { sessionRef, useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { useStartSettled } from '../sessions/ws/use-start-settled';
import { useOpenWorkerSession } from '../sessions/sidebar/use-open-worker-session';
import { useLoadGeneral } from '../settings/use-load-general';

const sayNotOpened = (listed: boolean) =>
  mfToast.error('Couldn’t open the session', listed ? {} : { description: 'It is no longer in the list.' });

/** Reads which banners the person wants, and opens the session a pressed one is about. */
export function BannerHost() {
  useLoadGeneral();
  const openElsewhere = useOpenWorkerSession();
  const open = async ({ workerId, chatId }: Arrivals['banner']) => {
    useUiPrefs.getState().setSidebarView('chats');
    const item = useWorkerSessions.getState().workers[workerId]?.items.find(({ id }) => id === chatId);
    if (workerId === getActiveDaemon().id) {
      const isCurrent = takeTurn();
      if (!(await openSessionOn(workerId, chatId, isCurrent)) && isCurrent()) sayNotOpened(!!item);
      return;
    }
    if (!item) return sayNotOpened(false);
    openElsewhere(sessionRef(workerId, item));
  };
  useArrival('banner', (banner) => void open(banner), useStartSettled());
  return null;
}
