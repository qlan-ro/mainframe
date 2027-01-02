import { useMemo, useRef, useState } from 'react';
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
  /** Also called for a save that ends after the editor has closed. */
  onEditsChange: (edits: PendingEdits | null) => void;
  onSaved: (draft: ArtifactDraft) => void;
}

function useFile(draft: ArtifactDraft) {
  const [path, setPath] = useState(draft.entrypoint);
  const file = draft.files.find((f) => f.path === path) ?? draft.files[0] ?? null;
  const decoded = useMemo(() => (file ? decodeDraftFile(file.path, file.contentBase64) : null), [file]);
  return { file, decoded, setPath };
}

type Texts = Record<string, string>;

const changedFrom = (edits: Texts, saved: Record<string, string | null>): Texts =>
  Object.fromEntries(Object.entries(edits).filter(([path, text]) => saved[path] !== text));

const savedTexts = (draft: ArtifactDraft) =>
  Object.fromEntries(draft.files.map(({ path, contentBase64 }) => [path, decodeDraftFile(path, contentBase64).text]));

function useEdits(initial: PendingEdits, onChange: DraftEditorInput['onEditsChange']) {
  const [edits, setEdits] = useState(initial);
  const latest = useRef(edits);
  function record(next: PendingEdits) {
    latest.current = next;
    setEdits(next);
    onChange(Object.keys(next.files).length > 0 ? next : null);
  }
  return { edits: edits.files, base: edits.revision, latest, record };
}

function missingFile(edits: Texts, draft: ArtifactDraft) {
  return Object.keys(edits).some((path) => !draft.files.some((file) => file.path === path));
}

function useSave(
  { source, draft, onSaved }: DraftEditorInput,
  { edits, base, latest, record }: ReturnType<typeof useEdits>,
) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState<StaleConflictState | null>(() =>
    missingFile(edits, draft) ? { baseRevision: base, latestDraft: draft, reloadError: null } : null,
  );
  const dirty = Object.keys(edits).length > 0;

  async function loadLatest(baseRevision: number) {
    const [latestDraft, reloadError] = await source.get(draft.id).then(
      (latest) => [latest, null] as const,
      (e: unknown) => [null, errorMessage(e, 'Couldn’t load the latest revision.')] as const,
    );
    setConflict({ baseRevision, latestDraft, reloadError });
  }

  async function save(expectedRevision = base) {
    if (!dirty) return;
    setSaving(true);
    setSaveError('');
    const remaining = Object.entries(edits).filter(
      ([path]) => !conflict?.latestDraft || conflict.latestDraft.files.some((file) => file.path === path),
    );
    const files = remaining.map(([path, text]) => ({ path, contentBase64: encodeTextToBase64(text) }));
    try {
      const saved = await source.edit(draft.id, { expectedRevision, files });
      // What was typed since the request went out is not in it.
      const pending = changedFrom(latest.current.files, edits);
      record({ revision: saved.revision, files: pending });
      const missing = missingFile(pending, saved);
      setConflict(missing ? { baseRevision: expectedRevision, latestDraft: saved, reloadError: null } : null);
      onSaved(saved);
    } catch (e) {
      record({ ...latest.current, files: changedFrom(latest.current.files, savedTexts(draft)) });
      if (isStaleRevisionError(e)) await loadLatest(expectedRevision);
      else setSaveError(errorMessage(e, 'Couldn’t save draft edits.'));
    } finally {
      setSaving(false);
    }
  }

  return { dirty, saving, saveError, setSaveError, conflict, setConflict, loadLatest, save };
}

export function useDraftEditor(input: DraftEditorInput) {
  const { draft, initialEdits, onEditsChange, onSaved } = input;
  const { file, decoded, setPath } = useFile(draft);
  const state = useEdits(initialEdits ?? { revision: draft.revision, files: {} }, onEditsChange);
  const { edits, base, latest, record } = state;
  const { dirty, saving, saveError, setSaveError, conflict, setConflict, loadLatest, save } = useSave(input, state);

  function change(text: string) {
    if (!file || decoded?.text == null) return;
    setSaveError('');
    const files = { ...latest.current.files, [file.path]: text };
    // Until a save answers, going back to the old text is a change to what it saves.
    record({
      revision: dirty ? base : draft.revision,
      files: saving ? files : changedFrom(files, { [file.path]: decoded.text }),
    });
  }

  function discard() {
    const newer = conflict?.latestDraft;
    record({ revision: newer?.revision ?? draft.revision, files: {} });
    setSaveError('');
    setConflict(null);
    if (newer) onSaved(newer);
  }

  return { file, decoded, setPath, edits, dirty, saving, saveError, conflict, loadLatest, save, change, discard };
}

export type DraftEditor = ReturnType<typeof useDraftEditor>;
