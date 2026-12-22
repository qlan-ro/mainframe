import { useEffect, useMemo, useState } from 'react';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { decodeDraftFile, encodeTextToBase64, errorMessage, isStaleRevisionError } from './draft-files';
import type { StaleConflictState } from './StaleConflictBanner';
import type { DraftSource } from './draft-source';

/** Unsaved text edits and the revision they were made against. */
export interface PendingEdits {
  revision: number;
  files: Record<string, string>;
}

export interface DraftEditorInput {
  source: Pick<DraftSource, 'get' | 'edit'>;
  draft: ArtifactDraft;
  /** Edits kept in memory for this same draft, restored on open. */
  initialEdits?: PendingEdits;
  onEditsChange: (edits: PendingEdits | null) => void;
  onSaved: (draft: ArtifactDraft) => void;
}

function useFile(draft: ArtifactDraft) {
  const [path, setPath] = useState(draft.entrypoint);
  const file = draft.files.find((f) => f.path === path) ?? draft.files[0] ?? null;
  const decoded = useMemo(() => (file ? decodeDraftFile(file.path, file.contentBase64) : null), [file]);
  return { file, decoded, setPath };
}

function withEdit(edits: Record<string, string>, path: string, text: string, saved: string) {
  const others = Object.entries(edits).filter(([other]) => other !== path);
  return Object.fromEntries(text === saved ? others : [...others, [path, text]]);
}

export function useDraftEditor({ source, draft, initialEdits, onEditsChange, onSaved }: DraftEditorInput) {
  const { file, decoded, setPath } = useFile(draft);
  const [edits, setEdits] = useState(initialEdits?.files ?? {});
  const [base, setBase] = useState(initialEdits?.revision ?? draft.revision);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState<StaleConflictState | null>(null);
  const dirty = Object.keys(edits).length > 0;

  useEffect(() => {
    onEditsChange(dirty ? { revision: base, files: edits } : null);
  }, [dirty, base, edits, onEditsChange]);

  async function loadLatest(baseRevision: number) {
    const [latestDraft, reloadError] = await source.get(draft.id).then(
      (latest) => [latest, null] as const,
      (e: unknown) => [null, errorMessage(e, 'Could not load the latest revision.')] as const,
    );
    setConflict({ baseRevision, latestDraft, reloadError });
  }

  async function save(expectedRevision = base) {
    if (!dirty) return;
    setSaving(true);
    setSaveError('');
    const files = Object.entries(edits).map(([path, text]) => ({ path, contentBase64: encodeTextToBase64(text) }));
    try {
      const saved = await source.edit(draft.id, { expectedRevision, files });
      setEdits({});
      setBase(saved.revision);
      setConflict(null);
      onSaved(saved);
    } catch (e) {
      if (isStaleRevisionError(e)) await loadLatest(expectedRevision);
      else setSaveError(errorMessage(e, 'Could not save draft edits.'));
    } finally {
      setSaving(false);
    }
  }

  function change(text: string) {
    if (!file || decoded?.text == null) return;
    setSaveError('');
    if (!dirty) setBase(draft.revision);
    setEdits(withEdit(edits, file.path, text, decoded.text));
  }

  function discard() {
    const latest = conflict?.latestDraft;
    setEdits({});
    setSaveError('');
    setBase(latest?.revision ?? draft.revision);
    setConflict(null);
    if (latest) onSaved(latest);
  }

  return { file, decoded, setPath, edits, dirty, saving, saveError, conflict, loadLatest, save, change, discard };
}

export type DraftEditor = ReturnType<typeof useDraftEditor>;
