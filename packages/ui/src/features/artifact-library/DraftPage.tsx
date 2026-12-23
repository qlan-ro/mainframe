import { useCallback, useEffect, useState } from 'react';
import type { ArtifactDraft, ArtifactDraftSummary } from '@/lib/api/artifacts';
import { Spinner } from '@/components/ui/spinner';
import { workerLabel } from '@/features/projects/placement/worker-client';
import { ArtifactBar } from './ArtifactBar';
import type { DraftVisibility } from './availability';
import { DraftEditorView, type DraftViewName } from './DraftEditorView';
import { DraftLoadError } from './DraftParts';
import type { DraftSource } from './draft-source';
import type { LibraryAccess } from './library-access';
import { useDraft } from './use-draft';
import type { PendingEdits } from './use-draft-editor';
import { type KeptEdits, WorkerUnavailablePanel } from './WorkerUnavailablePanel';

interface Props {
  source: DraftSource;
  draftId: string;
  title?: string;
  initialView?: DraftViewName;
  access: LibraryAccess | null;
  visible: DraftVisibility;
  /** The draft as the library last listed it. */
  listed?: ArtifactDraftSummary;
  onDirtyChange: (dirty: boolean) => void;
  onChanged: () => void;
  onDiscarded: () => void;
  onBack: () => void;
  onClose: () => void;
}

/** Unsaved edits outlive the worker going offline, in memory only. */
function useKeptEdits(draft: ArtifactDraft | undefined, dirtyChanged: (dirty: boolean) => void) {
  const [kept, setKept] = useState<KeptEdits | null>(null);
  const title = draft?.title;
  useEffect(() => {
    dirtyChanged(kept !== null);
  }, [kept, dirtyChanged]);
  const keep = useCallback(
    (edits: PendingEdits | null) => setKept(edits && title !== undefined ? { title, edits } : null),
    [title],
  );
  return { kept, keep, discard: () => setKept(null) };
}

export function DraftPage({ source, draftId, initialView = 'preview', access, visible, listed, ...props }: Props) {
  const { onDirtyChange, onChanged, onBack, onClose } = props;
  const opened = useDraft(source, draftId);
  const { draft, error, unavailable, reload, refresh } = opened;
  const blocked = !!draft && !visible(draft, source.projectId);
  const dirtyChanged = useCallback((dirty: boolean) => onDirtyChange(dirty && !blocked), [onDirtyChange, blocked]);
  const { kept, keep, discard } = useKeptEdits(draft, dirtyChanged);
  const newer = draft && listed && listed.revision > draft.revision ? listed : undefined;
  useEffect(() => {
    if (newer && !kept) refresh();
  }, [newer, kept, refresh]);

  if (draft && !blocked)
    return (
      <DraftEditorView
        source={opened.source}
        draft={draft}
        newer={newer}
        access={access}
        initialEdits={kept?.edits}
        initialView={kept ? 'edit' : initialView}
        onEditsChange={keep}
        onUpdated={(updated) => {
          opened.update(updated);
          onChanged();
        }}
        onReload={reload}
        onRefresh={refresh}
        onDiscarded={props.onDiscarded}
        onBack={onBack}
        onClose={onClose}
      />
    );
  return (
    <>
      <ArtifactBar title={props.title ?? kept?.title ?? 'Private draft'} isPrivate onBack={onBack} onClose={onClose} />
      {unavailable ? (
        <WorkerUnavailablePanel
          label={workerLabel(source.workerId)}
          message={unavailable}
          kept={kept}
          onRetry={reload}
          onDiscard={discard}
        />
      ) : error ? (
        <DraftLoadError error={error} onRetry={reload} />
      ) : blocked ? (
        <p className="p-4 text-sm text-muted-foreground" role="status">
          Project access is required to open this draft.
        </p>
      ) : (
        <div role="status" className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Spinner />
          Loading draft…
        </div>
      )}
    </>
  );
}
