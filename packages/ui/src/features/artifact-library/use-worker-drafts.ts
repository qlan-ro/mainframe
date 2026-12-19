import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ArtifactDraft, ArtifactDraftSummary } from '@/lib/api/artifacts';
import { WorkerUnavailable } from '@/features/projects/placement/worker-client';
import { type DraftSource, DraftLinkGone, workerDraftSource } from './draft-source';
import type { DraftLink } from './draft-links';
import { errorMessage } from './draft-files';
import type { PendingEdits } from './DraftDetailPane';
import type { KeptEdits } from './WorkerUnavailablePanel';

const blocking = (e: unknown) => e instanceof WorkerUnavailable || e instanceof DraftLinkGone;

/** Every call checks the link first; a refused or unreachable worker reports `onBlocked`. */
export function useGuardedSource(
  activeId: string,
  projectId: string,
  link: DraftLink,
  onBlocked: (e: unknown) => void,
): DraftSource {
  return useMemo(() => {
    const raw = workerDraftSource(activeId, projectId, link);
    const guard = <T>(request: Promise<T>) =>
      request.catch((e: unknown) => {
        if (blocking(e)) onBlocked(e);
        throw e;
      });
    return {
      list: () => guard(raw.list()),
      get: (draftId) => guard(raw.get(draftId)),
      edit: (draftId, input) => guard(raw.edit(draftId, input)),
    };
  }, [activeId, projectId, link, onBlocked]);
}

export function useDraftList(source: DraftSource) {
  const [drafts, setDrafts] = useState<ArtifactDraftSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      source
        .list()
        .then(setDrafts, (e: unknown) => {
          if (!blocking(e)) setError(errorMessage(e, 'Could not load private drafts.'));
        })
        .finally(() => setLoading(false)),
    [source],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const reload = useCallback(() => {
    setLoading(true);
    setError(null);
    void load();
  }, [load]);
  return { drafts, loading, error, reload };
}

export function useOpenDraft(source: DraftSource) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ArtifactDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const open = useCallback(
    (draftId: string) => {
      const n = ++seq.current;
      setSelectedId(draftId);
      setDraft(null);
      setError(null);
      setLoading(true);
      source
        .get(draftId)
        .then(
          (doc) => {
            if (n === seq.current) setDraft(doc);
          },
          (e: unknown) => {
            if (n === seq.current && !blocking(e)) setError(errorMessage(e, 'Could not load this draft.'));
          },
        )
        .finally(() => {
          if (n === seq.current) setLoading(false);
        });
    },
    [source],
  );
  const drop = useCallback(() => {
    ++seq.current;
    setDraft(null);
    setLoading(false);
  }, []);
  return { selectedId, draft, setDraft, loading, error, open, drop };
}

/** Unsaved edits survive going offline, for the same draft only; switching drafts asks first. */
export function useKeptEdits(opened: ReturnType<typeof useOpenDraft>, onDirtyChange: (dirty: boolean) => void) {
  const [kept, setKept] = useState<KeptEdits | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const { draft, selectedId, open } = opened;
  useEffect(() => {
    onDirtyChange(kept !== null);
  }, [kept, onDirtyChange]);
  const keep = useCallback(
    (edits: PendingEdits | null) => setKept(edits && draft ? { draftId: draft.id, title: draft.title, edits } : null),
    [draft],
  );
  function select(draftId: string) {
    if (kept && kept.draftId !== draftId) setPending(draftId);
    else if (draftId !== selectedId) open(draftId);
  }
  function confirm() {
    if (!pending) return;
    setKept(null);
    setPending(null);
    open(pending);
  }
  return { kept, keep, discard: () => setKept(null), pending, select, confirm, cancel: () => setPending(null) };
}
