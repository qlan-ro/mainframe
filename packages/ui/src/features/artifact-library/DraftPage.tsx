import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { useCallback, useEffect } from 'react';
import type { ArtifactDraftSummary } from '@/lib/api/artifacts';
import { Spinner } from '@/components/ui/spinner';
import { workerLabel } from '@/features/projects/placement/worker-client';
import { ArtifactBar } from './ArtifactBar';
import type { DraftVisibility } from './availability';
import { DraftEditorView, type DraftViewName } from './DraftEditorView';
import { DraftLoadError } from './DraftParts';
import type { DraftSource } from './draft-source';
import { useKeptEdits } from './kept-edits';
import type { LibraryAccess } from './library-access';
import type { PublishedVersion } from './PublishDraft';
import { useDraft } from './use-draft';
import { WorkerUnavailablePanel } from './WorkerUnavailablePanel';

export interface DraftVersions {
  members?: CloudMember[];
  onVersion?: (artifactId: string, version: number, view?: 'comments' | 'history') => void;
}

interface Props extends DraftVersions {
  source: DraftSource;
  draftId: string;
  title?: string;
  initialView?: DraftViewName;
  access: LibraryAccess | null;
  /** Why this project can't publish, for the greyed button. */
  publishBlock?: string;
  visible: DraftVisibility;
  /** The draft as the library last listed it. */
  listed?: ArtifactDraftSummary;
  onDirtyChange: (dirty: boolean) => void;
  onChanged: () => void;
  onPublished: (version: PublishedVersion) => void;
  onDiscarded: () => void;
  onBack: () => void;
  onClose: () => void;
}

export function DraftPage({ source, draftId, initialView = 'preview', access, visible, listed, ...props }: Props) {
  const { onDirtyChange, onChanged, onBack, onClose } = props;
  const opened = useDraft(source, draftId);
  const { draft, error, unavailable, reload, refresh } = opened;
  const blocked = !!draft && !visible(draft, source.projectId);
  const dirtyChanged = useCallback((dirty: boolean) => onDirtyChange(dirty && !blocked), [onDirtyChange, blocked]);
  const { kept, keep, discard } = useKeptEdits(source, draftId, draft, dirtyChanged);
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
        members={props.members}
        onVersion={props.onVersion}
        access={access}
        publishBlock={props.publishBlock}
        initialEdits={kept?.edits}
        initialView={kept ? 'edit' : initialView}
        onEditsChange={keep}
        onUpdated={(updated) => {
          opened.update(updated);
          onChanged();
        }}
        onReload={reload}
        onRefresh={refresh}
        onPublished={props.onPublished}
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
