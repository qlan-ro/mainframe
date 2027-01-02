import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircleIcon } from 'lucide-react';
import { type ArtifactDraft, createArtifactDraft } from '@/lib/api/artifacts';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ChosenFiles } from './ChosenFiles';
import { errorMessage } from './draft-files';
import { WorkerFileBrowser } from './WorkerFileBrowser';

interface CaptureDraftViewProps {
  projectId: string;
  chatId?: string;
  onCaptured: (draft: ArtifactDraft) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

function useNewDraft({ projectId, chatId, onCaptured, onDirtyChange }: CaptureDraftViewProps) {
  const [title, setTitle] = useState('');
  const [paths, setPaths] = useState<string[]>([]);
  const [picked, setPicked] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = paths.includes(picked) ? picked : (paths[0] ?? '');
  const filled = !!title.trim() || paths.length > 0;
  useEffect(() => {
    onDirtyChange(filled);
    return () => onDirtyChange(false);
  }, [filled, onDirtyChange]);
  const ready = !submitting && !!title.trim() && paths.length > 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    setSubmitting(true);
    setError(null);
    try {
      const chat = chatId ? { chatId } : {};
      onCaptured(await createArtifactDraft(projectId, { title: title.trim(), entrypoint: first, paths, ...chat }));
    } catch (err) {
      setError(errorMessage(err, 'Try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  const toggle = (path: string) =>
    setPaths((now) => (now.includes(path) ? now.filter((p) => p !== path) : [...now, path]));
  return { title, setTitle, paths, toggle, first, setFirst: setPicked, submitting, ready, error, submit };
}

export function CaptureDraftView(props: CaptureDraftViewProps) {
  const { projectId, chatId, onCancel } = props;
  const draft = useNewDraft(props);
  return (
    <form
      onSubmit={(event) => void draft.submit(event)}
      data-testid="artifact-library-capture-view"
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <header className="shrink-0 border-b border-border px-4 py-2.5">
        <h2 className="text-title font-semibold">New draft from files</h2>
        <p className="text-sm text-muted-foreground">Copies the files you choose. The originals stay as they are.</p>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        {draft.error && (
          <Alert variant="fail" data-testid="artifact-library-capture-error">
            <AlertCircleIcon />
            <AlertTitle>Couldn’t create the draft</AlertTitle>
            <AlertDescription>{draft.error}</AlertDescription>
          </Alert>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="artifact-capture-title">Title</Label>
          <Input
            id="artifact-capture-title"
            data-testid="artifact-library-capture-title"
            placeholder="e.g. Launch brief"
            autoFocus
            value={draft.title}
            onChange={(event) => draft.setTitle(event.target.value)}
            maxLength={200}
          />
        </div>
        <WorkerFileBrowser projectId={projectId} chatId={chatId} chosen={draft.paths} onToggle={draft.toggle} />
        <ChosenFiles paths={draft.paths} first={draft.first} onFirst={draft.setFirst} onRemove={draft.toggle} />
      </div>
      <footer className="flex shrink-0 justify-end gap-2 border-t border-border px-4 py-3">
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="artifact-library-capture-cancel"
          disabled={draft.submitting}
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          data-testid="artifact-library-capture-submit"
          busy={draft.submitting}
          disabledReason={draft.ready || draft.submitting ? undefined : 'Give it a title and choose a file first'}
        >
          Create draft
        </Button>
      </footer>
    </form>
  );
}
