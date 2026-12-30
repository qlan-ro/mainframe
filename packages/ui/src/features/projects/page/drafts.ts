import { useMemo } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { useDraftAccess } from '../../artifact-library/availability';
import { knownDrafts } from '../../artifact-library/draft-names';
import { activeDraftSource, linkedDraftSource, type DraftSource } from '../../artifact-library/draft-source';
import { currentDraftLinks } from '../../artifact-library/linked-workers';
import { readShelf, type DraftEntry, type Shelf } from '../../artifact-library/use-drafts';
import { useRemoteDaemons } from '../../daemon/use-daemon-registry';
import { useIsDeleted } from '../../undo-delete/pending';
import { useActiveWorkerId } from '../placement/worker-client';
import { createShelf, type ShelfSource } from './shelf';

export interface OwnDraft extends DraftEntry {
  /** The project on the active worker it is listed under. */
  projectId: string;
}

interface Place extends ShelfSource<Shelf> {
  projectId: string;
  source: DraftSource;
}

const shelf = createShelf<Shelf>(60_000);

async function readPlace(source: DraftSource, activeId: string, projectId: string) {
  const read = await readShelf(source, activeId, projectId);
  if (read.error) throw new Error(read.error);
  return read;
}

function placesOf(activeId: string, projectId: string, remotes: DaemonMeta[]): Place[] {
  const links = currentDraftLinks(activeId, projectId, remotes);
  const sources = [
    activeDraftSource(activeId, projectId),
    ...links.map((link) => linkedDraftSource(activeId, projectId, link)),
  ];
  return sources.map((source) => ({
    key: JSON.stringify([source.workerId, source.projectId, activeId, projectId]),
    projectId,
    source,
    load: () => readPlace(source, activeId, projectId),
  }));
}

/** This person's private drafts in the given projects, wherever they were made. */
export function useOwnDrafts(projectIds: readonly string[]) {
  const activeId = useActiveWorkerId();
  const remotes = useRemoteDaemons();
  const visible = useDraftAccess();
  const discarded = useIsDeleted('draft');
  const listed = JSON.stringify(projectIds);
  const places = useMemo(
    () => (JSON.parse(listed) as string[]).flatMap((id) => placesOf(activeId, id, remotes)),
    [activeId, listed, remotes],
  );
  const { entries, reload } = shelf.useShelf(places);
  const drafts = places.flatMap(({ projectId, source }, i): OwnDraft[] => {
    const linked = source.workerId !== activeId;
    const { drafts: found, offline = false } = entries[i]?.value ?? {
      drafts: linked ? knownDrafts(activeId, projectId, source.workerId) : [],
    };
    return found
      .filter((draft) => visible(draft, projectId, source.projectId) && !discarded(source.workerId, draft.id))
      .map((draft) => ({ draft, projectId, source, offline }));
  });
  const here = entries.filter((_, i) => places[i]?.source.workerId === activeId);
  return { drafts, loading: here.some((e) => !e), failed: here.some((e) => e?.failed), reload };
}
