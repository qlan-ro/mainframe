/** Publishes the sessions teammates share to the sidebar, each under its project. Draws nothing. */
import { useCallback, useMemo } from 'react';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { followShare, useFollowedShare } from '../../branch-view/navigation';
import type { ShareScope } from '../../branch-view/scope';
import { useProjectShares } from '../../branch-view/shares';
import { copyKey, linkedCopies, useSharedWork } from '../../cloud/workspace';
import { useSwitchToWorker } from '../../daemon/use-switch-to-worker';
import type { LinkedTreeRow } from '../../projects/project-tree';
import { memberName } from '../../shared-sessions';
import { shareRowKey } from '../new-thread/column-guest';
import { takeTurn } from '../navigation-turn';
import { usePublishLinkedChats } from './linked-chats';
import type { SidebarProject } from './sidebar-projects';

/** A share is read through the local project linked to its Cloud one, so its worker has to be the active one. */
function useFollow(workerId: string, localId: string) {
  const switchToWorker = useSwitchToWorker();
  return useCallback(
    async (share: CloudShare) => {
      if (useFollowedShare.getState().followed?.share.id === share.id) return;
      const isCurrent = takeTurn();
      try {
        if (getActiveDaemon().id !== workerId) await switchToWorker(workerId, isCurrent);
        if (isCurrent()) followShare({ localId, share });
      } catch (error) {
        if (isCurrent())
          mfToast.error('Couldn’t open session', { description: error instanceof Error ? error.message : undefined });
      }
    },
    [workerId, localId, switchToWorker],
  );
}

function ShareSource({ projectId, workerId, scope }: { projectId: string; workerId: string; scope: ShareScope }) {
  const { shares, members } = useProjectShares(scope);
  const follow = useFollow(workerId, scope.localId);
  const { member } = scope;
  const rows = useMemo(
    () =>
      shares
        .filter((share) => share.ownerId !== member)
        .map((share): LinkedTreeRow => ({
          kind: 'linked',
          key: shareRowKey(share.id),
          // Cloud holds no title: that stays with whoever shares the session.
          title: 'Shared session',
          state: 'idle',
          offline: false,
          updatedAt: Date.parse(share.createdAt),
          person: memberName(members, share.ownerId) ?? 'A teammate',
          open: () => void follow(share),
        })),
    [shares, members, member, follow],
  );
  usePublishLinkedChats(`shares:${scope.project}`, projectId, rows);
  return null;
}

export function ShareSources({ projects }: { projects: readonly SidebarProject[] }) {
  const work = useSharedWork();
  if (!work?.snapshot) return null;
  const { account, snapshot } = work;
  const copies = linkedCopies(account, snapshot.projects);
  const active = getActiveDaemon().id;
  return projects.map(({ id, cloud, places = [] }) => {
    const project = snapshot.projects.find((p) => p.id === cloud);
    const linked = places.filter((p) => copies.get(copyKey(p.workerId, p.projectId)) === cloud);
    const place = linked.find((p) => p.workerId === active) ?? linked.find((p) => p.online);
    if (!project || !place) return null;
    const scope = {
      localId: place.projectId,
      account,
      project: project.id,
      projectName: project.name,
      member: project.membershipId,
    };
    return <ShareSource key={project.id} projectId={id} workerId={place.workerId} scope={scope} />;
  });
}
