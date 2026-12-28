import { FadeLabel } from '@/components/ui/fade-label';
import { AlertTriangleIcon, RefreshCwIcon, SaveIcon } from 'lucide-react';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { Button } from '@/components/ui/button';
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '@/components/ui/code-block';
import { computeLineDiff, decodeDraftFile } from './draft-files';

export interface StaleConflictState {
  baseRevision: number;
  latestDraft: ArtifactDraft | null;
  reloadError: string | null;
}

interface StaleConflictBannerProps {
  conflict: StaleConflictState;
  activePath: string | null;
  unsavedEdits: Record<string, string>;
  saving: boolean;
  onRetryReload: () => void;
  onSaveOverLatest: () => void;
  onDiscardAndLoadLatest: () => void;
}

function ConflictDiff({
  latestDraft,
  activePath,
  unsavedEdits,
}: {
  latestDraft: ArtifactDraft;
  activePath: string | null;
  unsavedEdits: Record<string, string>;
}) {
  const editedPaths = Object.keys(unsavedEdits);
  const diffPath = activePath && activePath in unsavedEdits ? activePath : editedPaths[0];
  if (!diffPath) return null;

  const latestFile = latestDraft.files.find((f) => f.path === diffPath);
  const baseText = latestFile ? (decodeDraftFile(latestFile.path, latestFile.contentBase64).text ?? '') : '';
  const localText = unsavedEdits[diffPath] ?? '';
  const rows = computeLineDiff(baseText, localText);

  return (
    <CodeBlock size="sm" className="max-h-48" data-testid="artifact-library-stale-diff">
      <CodeBlockHeader>
        <CodeBlockTitle>
          <FadeLabel>
            {diffPath} (rev {latestDraft.revision} vs your unsaved edits)
          </FadeLabel>
        </CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockContent>
        {rows.map((row, index) => (
          <CodeBlockLine
            key={index}
            variant={row.kind === 'added' ? 'added' : row.kind === 'removed' ? 'removed' : 'default'}
          >
            {row.text}
          </CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

export function StaleConflictBanner({
  conflict,
  activePath,
  unsavedEdits,
  saving,
  onRetryReload,
  onSaveOverLatest,
  onDiscardAndLoadLatest,
}: StaleConflictBannerProps) {
  const latestRev = conflict.latestDraft?.revision;

  return (
    <div
      role="alert"
      data-testid="artifact-library-stale-banner"
      className="flex flex-col gap-3 rounded-md border border-warning-border bg-warning-surface p-3 text-sm"
    >
      <div className="flex items-start gap-2">
        <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-medium text-foreground">Draft changed before save</p>
          <p className="text-xs text-muted-foreground">
            {latestRev !== undefined
              ? `This draft is now at rev ${latestRev} (you edited from rev ${conflict.baseRevision}). Your unsaved edits are preserved below.`
              : `This draft changed after rev ${conflict.baseRevision}. Your unsaved edits are preserved.`}
          </p>
          {conflict.reloadError && <p className="text-xs text-fail">{conflict.reloadError}</p>}
        </div>
      </div>

      {conflict.latestDraft && (
        <ConflictDiff latestDraft={conflict.latestDraft} activePath={activePath} unsavedEdits={unsavedEdits} />
      )}

      <div className="flex flex-wrap items-center gap-2">
        {conflict.latestDraft ? (
          <>
            <Button
              size="sm"
              data-testid="artifact-library-stale-save-anyway"
              disabled={saving}
              onClick={onSaveOverLatest}
            >
              <SaveIcon className="size-3.5" />
              Save my edits as rev {conflict.latestDraft.revision + 1}
            </Button>
            <Button
              size="sm"
              variant="outline"
              data-testid="artifact-library-stale-discard"
              disabled={saving}
              onClick={onDiscardAndLoadLatest}
            >
              Discard my edits and load rev {conflict.latestDraft.revision}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="outline" data-testid="artifact-library-stale-reload" onClick={onRetryReload}>
            <RefreshCwIcon className="size-3.5" />
            Reload latest revision
          </Button>
        )}
      </div>
    </div>
  );
}
