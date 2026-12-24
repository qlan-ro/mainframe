import { AlertCircleIcon, FileIcon, RefreshCwIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { DecodedDraftFile } from './draft-files';

interface GuardProps {
  /** What would be lost. */
  children: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DirtyGuardBanner({ children, onConfirm, onCancel }: GuardProps) {
  return (
    <div
      role="alert"
      data-testid="artifact-library-dirty-guard"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-warning-border bg-warning-surface px-4 py-2 text-xs"
    >
      <span className="font-medium text-foreground">{children}</span>
      <div className="flex items-center gap-2">
        <Button size="xs" variant="outline" data-testid="artifact-library-dirty-stay" onClick={onCancel}>
          Keep editing
        </Button>
        <Button size="xs" variant="destructive" data-testid="artifact-library-dirty-discard" onClick={onConfirm}>
          Discard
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
        className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
      >
        <FileIcon className="size-6 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium text-foreground">Binary file is read-only</p>
        <p className="text-xs text-muted-foreground">
          {path} cannot be edited as text. Switch to a text file to make edits.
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
      className="min-h-64 flex-1 resize-none rounded-none border-0 p-4 font-mono shadow-none text-xs leading-relaxed"
    />
  );
}
