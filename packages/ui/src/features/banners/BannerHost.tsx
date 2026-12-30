import type { Arrivals } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useArrival } from '@/lib/host/use-arrival';
import { openSessionOn } from '@/lib/session-nav';
import { useUiPrefs } from '@/store/ui-prefs';
import { takeTurn } from '../sessions/navigation-turn';
import { sessionRef, useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { useStartSettled } from '../sessions/ws/use-start-settled';
import { useOpenWorkerSession } from '../sessions/sidebar/use-open-worker-session';

/** Opens the session a pressed banner is about. */
export function BannerHost() {
  const openElsewhere = useOpenWorkerSession();
  const open = ({ workerId, chatId }: Arrivals['banner']) => {
    useUiPrefs.getState().setSidebarView('chats');
    if (workerId === getActiveDaemon().id) return void openSessionOn(workerId, chatId, takeTurn());
    const item = useWorkerSessions.getState().workers[workerId]?.items.find(({ id }) => id === chatId);
    if (item) openElsewhere(sessionRef(workerId, item));
  };
  useArrival('banner', open, useStartSettled());
  return null;
}
