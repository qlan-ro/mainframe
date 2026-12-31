/**
 * Home (D59): the personal assistant, opened from any worker. It never lives on
 * a shared project worker, so from one it opens on the person's own worker.
 */
import { useAuiState } from '@assistant-ui/react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { isWorkspace } from '@/lib/daemon/workspace';
import { mfToast } from '@/lib/toast';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { resolveDefaultAdapterId } from '../sessions/new-thread/default-adapter';
import { useSwitchToWorker } from '../daemon/use-switch-to-worker';
import { endOpening, takeTurn, useIsSelectionElsewhere } from '../sessions/navigation-turn';
import { useBotDirectory } from './bot-directory';
import { useOpenProjectHome } from './open-elsewhere';
import { openHome } from './placement/open-placed';
import { useActiveWorkerId, WorkerUnavailable } from './placement/worker-client';

const refuseHere = () => Promise.reject(new WorkerUnavailable('Home isn’t available on a shared project worker.'));

function useOpenFromSharedWorker() {
  const switchToWorker = useSwitchToWorker();
  const adapters = useAdapters();
  const defaultId = useSettingsStore((s) => s.general.defaultAdapterId);
  return async () => {
    const isCurrent = takeTurn();
    try {
      await openHome({
        projectId: NO_PROJECT,
        originName: 'Home',
        adapterId: resolveDefaultAdapterId(defaultId, adapters),
        openHere: refuseHere,
        switchToWorker,
        isCurrent,
      });
    } catch (error) {
      if (!isCurrent()) return;
      endOpening();
      mfToast.error('Couldn’t open Home', { description: error instanceof Error ? error.message : undefined });
    }
  };
}

export function useHome() {
  const shared = isWorkspace(useActiveWorkerId());
  const active = useAuiState((s) => s.threadListItem?.remoteId);
  const { data } = useBotDirectory(shared ? undefined : NO_PROJECT);
  const elsewhere = useIsSelectionElsewhere(active);
  const openHere = useOpenProjectHome();
  const openFromSharedWorker = useOpenFromSharedWorker();
  return {
    open: () => (shared ? openFromSharedWorker() : openHere()),
    selected: !elsewhere && !!active && !!data?.bots.some((bot) => bot.coordinator && bot.chatId === active),
  };
}
