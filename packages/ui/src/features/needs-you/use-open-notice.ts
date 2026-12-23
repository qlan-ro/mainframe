import { createCloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { mfToast } from '@/lib/toast';
import { useProjectsStore } from '@/store/projects';
import { followShare } from '../branch-view/navigation';
import { markNoticeRead } from '../cloud/notices';
import { openSharedHome } from '../cloud/shared-home';
import { boundProject, useSharedWork } from '../cloud/workspace';
import { useSwitchToWorker } from '../daemon/use-switch-to-worker';
import { useOpenArtifact } from '../projects/page/open-artifact';
import { takeTurn } from '../sessions/navigation-turn';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import type { NoticeItem } from './notices';

type News = Exclude<NoticeItem, { kind: 'ended' }>;

/** Opens what a teammate shared. A notice is read once its item is on screen, or turns out to be gone. */
export function useOpenNotice() {
  const port = useDaemonPort();
  const switchToWorker = useSwitchToWorker();
  const account = useSharedWork()?.account;
  const openArtifact = useOpenArtifact();

  async function openSession({ notice, project }: News) {
    if (!account) return;
    const isCurrent = takeTurn();
    const bound = boundProject(account, project);
    const listed = useProjectsStore.getState().projects.some(({ id }) => id === bound);
    const to = { port, switchToWorker, isCurrent };
    const localId = bound && listed ? bound : await openSharedHome(account, project, to);
    const shares = await createCloudSharesApi(account.transport, project.id).list();
    if (!localId || !isCurrent()) return;
    const share = shares.find(({ id }) => id === notice.itemId);
    if (share) return followShare({ localId, share });
    markNoticeRead(account.profile.id, notice);
    mfToast.info(`${notice.from.name} stopped sharing this session`);
  }

  return async (item: News) => {
    if (!account) return;
    if (item.kind === 'published') {
      const opened = await openArtifact({
        shared: item.project,
        initialVersion: { artifactId: item.notice.itemId },
      });
      if (opened) markNoticeRead(account.profile.id, item.notice);
      return;
    }
    try {
      await openSession(item);
    } catch (error) {
      if (!account.signal.aborted)
        mfToast.error('Couldn’t open session', { description: error instanceof Error ? error.message : undefined });
    }
  };
}
