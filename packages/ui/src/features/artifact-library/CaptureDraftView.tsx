import { useState } from 'react';
import { AlertCircleIcon, FileIcon, XIcon } from 'lucide-react';
import { type ArtifactDraft, createArtifactDraft } from '@/lib/api/artifacts';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorMessage } from './draft-files';
import { WorkerFileBrowser } from './WorkerFileBrowser';

interface CaptureDraftViewProps {
  projectId: string;
  chatId?: string;
  onCaptured: (draft: ArtifactDraft) => void;
  onCancel: () => void;
}

function SelectedFilesList({
  paths,
  entrypoint,
  onSelectEntrypoint,
  onRemove,
}: {
  paths: string[];
  entrypoint: string;
  onSelectEntrypoint: (path: string) => void;
  onRemove: (path: string) => void;
}) {
  if (paths.length === 0) {
    return <p className="text-xs text-muted-foreground">Select one or more files from the worker to snapshot.</p>;
  }

  return (
    <ul className="flex flex-col gap-1.5" data-testid="artifact-library-capture-selected">
      {paths.map((path) => {
        const isEntry = path === entrypoint;
        return (
          <li
            key={path}
            className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs"
          >
            <FileIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate font-mono text-foreground">{path}</span>
            {isEntry ? (
              <Badge variant="secondary" data-testid={`artifact-library-capture-entry-badge-${path}`}>
                Entrypoint
              </Badge>
            ) : (
              <Button
                size="xs"
                variant="ghost"
                data-testid={`artifact-library-capture-entrypoint-${path}`}
                onClick={() => onSelectEntrypoint(path)}
              >
                Set entrypoint
              </Button>
            )}
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`Remove ${path}`}
              data-testid={`artifact-library-capture-remove-${path}`}
              onClick={() => onRemove(path)}
            >
              <XIcon className="size-3" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

export function CaptureDraftView({ projectId, chatId, onCaptured, onCancel }: CaptureDraftViewProps) {
  const [title, setTitle] = useState('');
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [entrypoint, setEntrypoint] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const togglePath = (path: string) => {
    setSelectedPaths((prev) => {
      const exists = prev.includes(path);
      const next = exists ? prev.filter((p) => p !== path) : [...prev, path];
      if (!exists && !entrypoint) setEntrypoint(path);
      if (exists && entrypoint === path) setEntrypoint(next[0] ?? '');
      return next;
    });
  };

  const addManualPath = (path: string) => {
    if (!selectedPaths.includes(path)) {
      setSelectedPaths((prev) => [...prev, path]);
      if (!entrypoint) setEntrypoint(path);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || selectedPaths.length === 0) return;
    const chosenEntrypoint = entrypoint && selectedPaths.includes(entrypoint) ? entrypoint : selectedPaths[0]!;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await createArtifactDraft(projectId, {
        title: trimmedTitle,
        entrypoint: chosenEntrypoint,
        paths: selectedPaths,
        ...(chatId ? { chatId } : {}),
      });
      onCaptured(created);
    } catch (err) {
      setSubmitError(errorMessage(err, 'Could not capture artifact draft.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      data-testid="artifact-library-capture-view"
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-auto p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-title font-semibold text-foreground">Capture private draft from worker files</h3>
          <p className="text-xs text-muted-foreground">
            Takes an independent snapshot on this worker. Later edits to the source files won’t affect this draft.
          </p>
        </div>
        <Button size="sm" variant="outline" data-testid="artifact-library-capture-cancel" onClick={onCancel}>
          Cancel
        </Button>
      </div>

      {submitError && (
        <Alert variant="fail" data-testid="artifact-library-capture-error">
          <AlertCircleIcon className="size-4" />
          <AlertTitle>Capture failed</AlertTitle>
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="artifact-capture-title">Draft title</Label>
        <Input
          id="artifact-capture-title"
          data-testid="artifact-library-capture-title"
          placeholder="e.g. Launch brief"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
        />
      </div>

      <WorkerFileBrowser
        projectId={projectId}
        chatId={chatId}
        selectedPaths={selectedPaths}
        onTogglePath={togglePath}
        onAddManualPath={addManualPath}
      />

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-foreground">
          Selected bundle ({selectedPaths.length} {selectedPaths.length === 1 ? 'file' : 'files'})
        </span>
        <SelectedFilesList
          paths={selectedPaths}
          entrypoint={entrypoint}
          onSelectEntrypoint={setEntrypoint}
          onRemove={togglePath}
        />
      </div>

      <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-3">
        <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          data-testid="artifact-library-capture-submit"
          disabled={submitting || !title.trim() || selectedPaths.length === 0}
        >
          {submitting ? 'Capturing…' : 'Capture draft'}
        </Button>
      </div>
    </form>
  );
}
