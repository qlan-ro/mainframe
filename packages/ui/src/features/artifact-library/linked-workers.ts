import { useMemo } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { listWorkerBindings } from '@/features/sessions/run-on/worker-bindings';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { useActiveWorkerId } from '@/features/projects/placement/worker-client';
import { peekRemoteDaemons, useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { type DraftLink, resolveDraftLinks } from './draft-links';

const pairedIn = (remotes: DaemonMeta[]) => (workerId: string) =>
  workerId === LOCAL_WORKER || remotes.some((m) => m.id === workerId);

/** The links as confirmed right now; read again before every request. */
export function currentDraftLinks(activeId: string, projectId: string): DraftLink[] {
  return resolveDraftLinks(listWorkerBindings(), activeId, projectId, pairedIn(peekRemoteDaemons()));
}

export function useDraftLinks(projectId: string): DraftLink[] {
  const activeId = useActiveWorkerId();
  const remotes = useRemoteDaemons();
  return useMemo(
    () => resolveDraftLinks(listWorkerBindings(), activeId, projectId, pairedIn(remotes)),
    [activeId, projectId, remotes],
  );
}
