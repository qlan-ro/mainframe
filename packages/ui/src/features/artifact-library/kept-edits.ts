/** Unsaved edits to one draft on one worker. They outlive the page, the worker going offline and a switch to another one. */
import { useEffect, useRef, useState } from 'react';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { createShelf } from '@/lib/unsent-shelf';
import type { DraftSource } from './draft-source';
import type { PendingEdits } from './use-draft-editor';

export interface KeptEdits {
  title: string;
  edits: PendingEdits;
}

const shelf = createShelf<KeptEdits>();

/** The person left the draft without them, or it is gone. */
export const dropKeptEdits = (source: DraftSource, draftId: string): void => void shelf.take(source.workerId, draftId);

export function useKeptEdits(
  source: DraftSource,
  draftId: string,
  draft: ArtifactDraft | undefined,
  dirtyChanged: (dirty: boolean) => void,
) {
  const [kept, setKept] = useState(() => shelf.peek(source.workerId, draftId) ?? null);
  const written = useRef(kept);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  useEffect(() => {
    dirtyChanged(kept !== null);
  }, [kept, dirtyChanged]);
  function keep(edits: PendingEdits | null) {
    // A save that ends after its page closed must not replace what a newer page holds.
    if (!open.current && shelf.peek(source.workerId, draftId) !== (written.current ?? undefined)) return;
    const next = edits && draft ? { title: draft.title, edits } : null;
    if (next) shelf.keep(source.workerId, draftId, next);
    else dropKeptEdits(source, draftId);
    written.current = next;
    setKept(next);
  }
  return { kept, keep, discard: () => keep(null) };
}
