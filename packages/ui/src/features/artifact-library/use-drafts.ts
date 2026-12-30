/** Every private draft of a project, wherever it was made, as one list. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ArtifactDraftSummary } from '@/lib/api/artifacts';
import { remoteDaemonsLoaded } from '@/features/daemon/use-daemon-registry';
import { useActiveWorkerId } from '@/features/projects/placement/worker-client';
import { pollWhileVisible } from '../published-artifacts/requests';
import { useIsDeleted } from '../undo-delete/pending';
import { useDraftVisibility } from './availability';
import { errorMessage } from './draft-files';
import { keepDraftNames, knownDrafts, rememberDrafts } from './draft-names';
import { activeDraftSource, DraftLinkGone, type DraftSource, isUnreachable, linkedDraftSource } from './draft-source';
import type { DraftLink } from './draft-links';
import { useDraftLinks } from './linked-workers';

export interface DraftEntry {
  draft: ArtifactDraftSummary;
  source: DraftSource;
  offline: boolean;
}

export interface Shelf {
  source: DraftSource;
  drafts: ArtifactDraftSummary[];
  offline?: boolean;
  error?: string;
}

export function useDraftSources(projectId: string) {
  const activeId = useActiveWorkerId();
  // Compared by content: reloading the paired workers must not restart every list.
  const links = JSON.stringify(useDraftLinks(projectId));
  return useMemo(() => {
    const linked = JSON.parse(links) as DraftLink[];
    return [activeDraftSource(activeId, projectId), ...linked.map((l) => linkedDraftSource(activeId, projectId, l))];
  }, [activeId, projectId, links]);
}

export async function readShelf(source: DraftSource, activeId: string, projectId: string): Promise<Shelf> {
  const linked = source.workerId !== activeId;
  try {
    const drafts = await source.list();
    if (linked) rememberDrafts(activeId, projectId, source.workerId, drafts);
    return { source, drafts };
  } catch (e) {
    if (e instanceof DraftLinkGone) {
      rememberDrafts(activeId, projectId, source.workerId, []);
      return { source, drafts: [] };
    }
    if (isUnreachable(e)) return { source, drafts: knownDrafts(activeId, projectId, source.workerId), offline: true };
    return { source, drafts: [], error: errorMessage(e, 'Couldn’t load private drafts.') };
  }
}

/** One slow or offline worker never holds up the others. */
function useShelves(sources: DraftSource[], projectId: string) {
  const [read, setRead] = useState<Shelf[]>([]);
  const activeId = sources[0]!.workerId;
  const load = useCallback(() => {
    const linked = sources.slice(1).map((s) => s.workerId);
    if (remoteDaemonsLoaded()) keepDraftNames(activeId, projectId, linked);
    for (const source of sources)
      void readShelf(source, activeId, projectId).then((shelf) =>
        setRead((all) => [...all.filter((s) => s.source !== source && sources.includes(s.source)), shelf]),
      );
  }, [sources, activeId, projectId]);
  useEffect(() => {
    load();
    return pollWhileVisible(load);
  }, [load]);
  const shelves = sources.map(
    (source): Shelf | undefined =>
      read.find((s) => s.source === source) ??
      (source.workerId === activeId
        ? undefined
        : { source, drafts: knownDrafts(activeId, projectId, source.workerId) }),
  );
  const finding = sources.some((source) => !read.some((s) => s.source === source));
  return { shelves, finding, load };
}

export function useDrafts(projectId: string) {
  const sources = useDraftSources(projectId);
  const visible = useDraftVisibility(projectId);
  const discarded = useIsDeleted('draft');
  const { shelves, finding, load } = useShelves(sources, projectId);
  const drafts = shelves
    .flatMap((shelf): DraftEntry[] =>
      shelf
        ? shelf.drafts
            .filter((draft) => visible(draft, shelf.source.projectId) && !discarded(shelf.source.workerId, draft.id))
            .map((draft) => ({ draft, source: shelf.source, offline: shelf.offline === true }))
        : [],
    )
    .sort((a, b) => b.draft.updatedAt?.localeCompare(a.draft.updatedAt ?? '') ?? 0);
  return {
    sources,
    drafts,
    visible,
    loading: shelves[0] === undefined,
    /** A worker has not answered yet, so a draft may be missing from the list. */
    finding,
    error: shelves.find((s) => s?.error)?.error,
    reload: load,
  };
}
