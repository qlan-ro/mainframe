import { useEffect, useMemo, useState } from 'react';
import { AlertCircleIcon, EyeIcon, LockIcon, PencilIcon, RotateCcwIcon, SaveIcon } from 'lucide-react';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { decodeDraftFile, encodeTextToBase64, errorMessage, isStaleRevisionError } from './draft-files';
import { BundleFileStrip, EditorPanel } from './DraftDetailParts';
import { DraftPreview } from './DraftPreview';
import { StaleConflictBanner, type StaleConflictState } from './StaleConflictBanner';
import type { DraftSource } from './draft-source';

/** Unsaved text edits and the revision they were made against. */
export interface PendingEdits {
  revision: number;
  files: Record<string, string>;
}

interface DraftDetailPaneProps {
  source: DraftSource;
  draft: ArtifactDraft;
  /** Edits kept in memory for this same draft, restored on open. */
  initialEdits?: PendingEdits;
  onEditsChange?: (edits: PendingEdits | null) => void;
  onDraftUpdated: (draft: ArtifactDraft) => void;
  onChanged: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

export function DraftDetailPane({
  source,
  draft,
  initialEdits,
  onEditsChange,
  onDraftUpdated,
  onChanged,
  onDirtyChange,
}: DraftDetailPaneProps) {
  const [activePath, setActivePath] = useState<string | null>(draft.entrypoint || draft.files[0]?.path || null);
  const [tab, setTab] = useState<'preview' | 'edit'>('preview');
  const [unsavedEdits, setUnsavedEdits] = useState<Record<string, string>>(initialEdits?.files ?? {});
  const [editBase, setEditBase] = useState(initialEdits?.revision ?? draft.revision);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<StaleConflictState | null>(null);

  const dirtyPaths = Object.keys(unsavedEdits);
  const hasUnsaved = dirtyPaths.length > 0;

  useEffect(() => {
    onDirtyChange(hasUnsaved);
  }, [hasUnsaved, onDirtyChange]);

  useEffect(() => {
    onEditsChange?.(hasUnsaved ? { revision: editBase, files: unsavedEdits } : null);
  }, [hasUnsaved, editBase, unsavedEdits, onEditsChange]);

  const activeFile = useMemo(
    () => draft.files.find((f) => f.path === activePath) ?? draft.files[0] ?? null,
    [draft.files, activePath],
  );

  const decoded = useMemo(
    () => (activeFile ? decodeDraftFile(activeFile.path, activeFile.contentBase64) : null),
    [activeFile],
  );

  const fetchLatestForConflict = async (baseRevision: number) => {
    try {
      const latest = await source.get(draft.id);
      setConflict({ baseRevision, latestDraft: latest, reloadError: null });
    } catch (err) {
      setConflict({
        baseRevision,
        latestDraft: null,
        reloadError: errorMessage(err, 'Could not load the latest revision.'),
      });
    }
  };

  const performSave = async (expectedRevision: number) => {
    if (!hasUnsaved) return;
    setSaving(true);
    setSaveError(null);
    try {
      const files = Object.entries(unsavedEdits).map(([path, text]) => ({
        path,
        contentBase64: encodeTextToBase64(text),
      }));
      const saved = await source.edit(draft.id, { expectedRevision, files });
      setUnsavedEdits({});
      setEditBase(saved.revision);
      setConflict(null);
      onDraftUpdated(saved);
      onChanged();
    } catch (err) {
      if (isStaleRevisionError(err)) {
        await fetchLatestForConflict(expectedRevision);
      } else {
        setSaveError(errorMessage(err, 'Could not save draft edits.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTextChange = (nextText: string) => {
    if (!activeFile || !decoded || decoded.text === null) return;
    setSaveError(null);
    if (!hasUnsaved) setEditBase(draft.revision);
    setUnsavedEdits((prev) => {
      if (nextText === decoded.text) {
        const rest = { ...prev };
        delete rest[activeFile.path];
        return rest;
      }
      return { ...prev, [activeFile.path]: nextText };
    });
  };

  const handleDiscardAll = () => {
    setUnsavedEdits({});
    setSaveError(null);
    setEditBase(conflict?.latestDraft?.revision ?? draft.revision);
    if (conflict?.latestDraft) {
      onDraftUpdated(conflict.latestDraft);
    }
    setConflict(null);
  };

  return (
    <div data-testid="artifact-library-detail-pane" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3
              data-testid="artifact-library-draft-title"
              className="truncate text-title font-semibold text-foreground"
            >
              {draft.title}
            </h3>
            <Badge variant="secondary">
              <LockIcon className="size-3" aria-hidden />
              Private
            </Badge>
            <span data-testid="artifact-library-draft-revision" className="font-mono text-xs text-muted-foreground">
              rev {draft.revision}
            </span>
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {draft.files.length} {draft.files.length === 1 ? 'file' : 'files'} · entrypoint{' '}
            <span className="font-mono">{draft.entrypoint}</span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {hasUnsaved && (
            <Button
              size="sm"
              variant="outline"
              data-testid="artifact-library-discard"
              disabled={saving}
              onClick={handleDiscardAll}
            >
              <RotateCcwIcon className="size-3.5" />
              Discard
            </Button>
          )}
          <Button
            size="sm"
            data-testid="artifact-library-save"
            disabled={!hasUnsaved || saving || conflict !== null}
            onClick={() => void performSave(editBase)}
          >
            <SaveIcon className="size-3.5" />
            {saving ? 'Saving…' : hasUnsaved ? `Save (${dirtyPaths.length})` : 'Saved'}
          </Button>
        </div>
      </div>

      <BundleFileStrip
        draft={draft}
        activePath={activeFile?.path ?? null}
        unsavedEdits={unsavedEdits}
        onSelectPath={setActivePath}
      />

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
        {saveError && (
          <Alert variant="fail" data-testid="artifact-library-save-error">
            <AlertCircleIcon className="size-4" />
            <AlertTitle>Save failed</AlertTitle>
            <AlertDescription>{saveError}</AlertDescription>
          </Alert>
        )}

        {conflict && (
          <StaleConflictBanner
            conflict={conflict}
            activePath={activeFile?.path ?? null}
            unsavedEdits={unsavedEdits}
            saving={saving}
            onRetryReload={() => void fetchLatestForConflict(conflict.baseRevision)}
            onSaveOverLatest={() => {
              if (conflict.latestDraft) void performSave(conflict.latestDraft.revision);
            }}
            onDiscardAndLoadLatest={handleDiscardAll}
          />
        )}

        {activeFile && decoded ? (
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as 'preview' | 'edit')}
            className="flex min-h-0 flex-1 flex-col gap-3"
          >
            <TabsList>
              <TabsTrigger className="flex-none" value="preview" data-testid="artifact-library-tab-preview">
                <EyeIcon className="size-3.5" />
                Preview
              </TabsTrigger>
              <TabsTrigger className="flex-none" value="edit" data-testid="artifact-library-tab-edit">
                <PencilIcon className="size-3.5" />
                Edit
              </TabsTrigger>
            </TabsList>

            <TabsContent value="preview" className="flex min-h-0 flex-1 flex-col">
              <DraftPreview
                bundle={draft}
                file={activeFile}
                decoded={decoded}
                editedText={unsavedEdits[activeFile.path]}
              />
            </TabsContent>

            <TabsContent value="edit" className="flex min-h-0 flex-1 flex-col">
              <EditorPanel
                path={activeFile.path}
                decoded={decoded}
                value={unsavedEdits[activeFile.path] ?? decoded.text ?? ''}
                onChange={handleTextChange}
              />
            </TabsContent>
          </Tabs>
        ) : (
          <p className="text-sm text-muted-foreground">This draft has no files.</p>
        )}
      </div>
    </div>
  );
}
