import { useMemo } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { listArtifactDrafts, type ArtifactDraftSummary } from '@/lib/api/artifacts';
import { useDraftAccess } from '../../artifact-library/availability';
import { workerDraftSource } from '../../artifact-library/draft-source';
import { currentDraftLinks } from '../../artifact-library/linked-workers';
import { useRemoteDaemons } from '../../daemon/use-daemon-registry';
import { useActiveWorkerId } from '../placement/worker-client';
import { createShelf, type ShelfSource } from './shelf';

export interface OwnDraft {
  draft: ArtifactDraftSummary;
  /** The project on the active worker it is listed under. */
  projectId: string;
  /** The linked worker that holds it; absent for the active one. */
  worker?: string;
  /** The project's id on the worker that holds it. */
  owner: string;
}

type Shelf = Pick<OwnDraft, 'projectId' | 'worker' | 'owner'> & ShelfSource<ArtifactDraftSummary[]>;

const shelf = createShelf<ArtifactDraftSummary[]>(60_000);

function shelvesOf(activeId: string, projectId: string, remotes: DaemonMeta[]): Shelf[] {
  const links = currentDraftLinks(activeId, projectId, remotes).map((link) => ({
    key: JSON.stringify([link.workerId, link.projectId, activeId, projectId]),
    projectId,
    worker: link.workerId,
    owner: link.projectId,
    load: () => workerDraftSource(activeId, projectId, link).list(),
  }));
  const here = {
    key: JSON.stringify([activeId, projectId]),
    projectId,
    owner: projectId,
    load: () => listArtifactDrafts(projectId),
  };
  return [here, ...links];
}

/** This person's private drafts in the given projects, wherever they were made. */
export function useOwnDrafts(projectIds: readonly string[]) {
  const activeId = useActiveWorkerId();
  const remotes = useRemoteDaemons();
  const visible = useDraftAccess();
  const listed = JSON.stringify(projectIds);
  const shelves = useMemo(
    () => (JSON.parse(listed) as string[]).flatMap((id) => shelvesOf(activeId, id, remotes)),
    [activeId, listed, remotes],
  );
  const { entries, reload } = shelf.useShelf(shelves);
  const drafts = shelves.flatMap(({ projectId, worker, owner }, i): OwnDraft[] =>
    (entries[i]?.value ?? [])
      .filter((draft) => visible(draft, projectId, owner))
      .map((draft) => ({ draft, projectId, worker, owner })),
  );
  const here = entries.filter((_, i) => !shelves[i]?.worker);
  return { drafts, loading: here.some((e) => !e), failed: here.some((e) => e?.failed), reload };
}
