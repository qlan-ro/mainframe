import { AlertCircleIcon, FileIcon, LockIcon, PlusIcon, RefreshCwIcon } from 'lucide-react';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { DecodedDraftFile } from './draft-files';

export function DirtyGuardBanner({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  return (
    <div
      role="alert"
      data-testid="artifact-library-dirty-guard"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-warning-border bg-warning-surface px-4 py-2 text-xs"
    >
      <span className="font-medium text-foreground">You have unsaved edits. Discard them and continue?</span>
      <div className="flex items-center gap-2">
        <Button size="xs" variant="outline" data-testid="artifact-library-dirty-stay" onClick={onCancel}>
          Keep editing
        </Button>
        <Button size="xs" variant="destructive" data-testid="artifact-library-dirty-discard" onClick={onConfirm}>
          Discard edits
        </Button>
      </div>
    </div>
  );
}

export function DraftLoadError({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <Alert variant="fail" data-testid="artifact-library-draft-error" className="max-w-md">
        <AlertCircleIcon className="size-4" />
        <AlertTitle>Couldn’t load draft</AlertTitle>
        <AlertDescription>
          <p>{error}</p>
          {onRetry && (
            <Button size="xs" variant="outline" data-testid="artifact-library-draft-retry" onClick={onRetry}>
              <RefreshCwIcon className="size-3" />
              Retry
            </Button>
          )}
        </AlertDescription>
      </Alert>
    </div>
  );
}

export function EmptyDetailState({ onStartCapture }: { onStartCapture?: () => void }) {
  return (
    <div
      data-testid="artifact-library-empty-detail"
      className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
    >
      <LockIcon className="size-7 text-muted-foreground" aria-hidden />
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">
          {onStartCapture ? 'Select a private draft or capture worker files' : 'Select a private draft'}
        </p>
        <p className="max-w-sm text-xs text-muted-foreground">
          Drafts stay private on this worker and survive changes to the original source files.
        </p>
      </div>
      {onStartCapture && (
        <Button size="sm" variant="outline" data-testid="artifact-library-empty-capture" onClick={onStartCapture}>
          <PlusIcon className="size-3.5" />
          Capture files
        </Button>
      )}
    </div>
  );
}

export function BundleFileStrip({
  draft,
  activePath,
  unsavedEdits,
  onSelectPath,
}: {
  draft: ArtifactDraft;
  activePath: string | null;
  unsavedEdits: Record<string, string>;
  onSelectPath: (path: string) => void;
}) {
  return (
    <div
      data-testid="artifact-library-bundle-files"
      role="list"
      aria-label="Files in draft bundle"
      className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted/30 px-4 py-2"
    >
      {draft.files.map((file) => {
        const selected = file.path === activePath;
        const dirty = file.path in unsavedEdits;
        const isEntry = file.path === draft.entrypoint;
        return (
          <button
            key={file.path}
            type="button"
            data-testid={`artifact-library-bundle-file-${file.path}`}
            aria-current={selected ? 'true' : undefined}
            onClick={() => onSelectPath(file.path)}
            className={cn(
              'inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs transition-colors outline-none focus-visible:focus-line',
              selected
                ? 'border-border bg-background text-foreground shadow-xs'
                : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <FileIcon className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{file.path}</span>
            {isEntry && <span className="text-caption text-muted-foreground">(entry)</span>}
            {dirty && (
              <span
                aria-label="Unsaved edits"
                data-testid={`artifact-library-file-dirty-${file.path}`}
                className="size-1.5 shrink-0 rounded-full bg-warning-dot"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

export function EditorPanel({
  path,
  decoded,
  value,
  onChange,
}: {
  path: string;
  decoded: DecodedDraftFile;
  value: string;
  onChange: (next: string) => void;
}) {
  if (decoded.isBinary || decoded.text === null) {
    return (
      <div
        data-testid="artifact-library-binary-edit-guard"
        className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 rounded-md border border-border bg-card p-6 text-center"
      >
        <FileIcon className="size-6 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium text-foreground">Binary file is read-only</p>
        <p className="text-xs text-muted-foreground">
          {path} cannot be edited as text. Switch to a text file in this bundle to make edits.
        </p>
      </div>
    );
  }

  return (
    <Textarea
      data-testid="artifact-library-editor"
      aria-label={`Edit ${path}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      spellCheck={false}
      className="min-h-64 flex-1 resize-none font-mono text-xs leading-relaxed"
    />
  );
}
