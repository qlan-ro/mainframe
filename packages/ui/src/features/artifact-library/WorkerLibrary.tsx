/**
 * Private drafts on a linked personal worker, read and saved there. Offline,
 * only the worker's name shows; unsaved edits stay in memory for that draft.
 */
import { useCallback, useEffect, useState } from 'react';
import { ServerIcon } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import type { DraftLink } from './draft-links';
import type { DraftSource } from './draft-source';
import { DraftDetailPane, type PendingEdits } from './DraftDetailPane';
import { DirtyGuardBanner, DraftLoadError, EmptyDetailState } from './DraftDetailParts';
import { DraftListPane } from './DraftListPane';
import { type KeptEdits, WorkerUnavailablePanel } from './WorkerUnavailablePanel';
import { errorMessage } from './draft-files';
import { useDraftList, useGuardedSource, useKeptEdits, useOpenDraft } from './use-worker-drafts';

interface Props {
  activeId: string;
  projectId: string;
  link: DraftLink;
  label: string;
  onDirtyChange: (dirty: boolean) => void;
}

export function WorkerLibrary({ activeId, projectId, link, label, onDirtyChange }: Props) {
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const blocked = useCallback((e: unknown) => setUnavailable(errorMessage(e, `${label} is unavailable.`)), [label]);
  const source = useGuardedSource(activeId, projectId, link, blocked);
  const list = useDraftList(source);
  const opened = useOpenDraft(source);
  const edits = useKeptEdits(opened, onDirtyChange);
  const { drop } = opened;
  useEffect(() => {
    if (unavailable) drop();
  }, [unavailable, drop]);

  if (unavailable) {
    const retry = () => {
      setUnavailable(null);
      list.reload();
      if (opened.selectedId) opened.open(opened.selectedId);
    };
    return (
      <WorkerUnavailablePanel
        label={label}
        message={unavailable}
        kept={edits.kept}
        onRetry={retry}
        onDiscard={edits.discard}
      />
    );
  }

  return (
    <div data-testid="worker-library" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <p
        data-testid="worker-library-origin"
        className="flex items-center gap-2 border-b border-border px-4 py-2 text-xs text-muted-foreground"
      >
        <ServerIcon className="size-3.5" aria-hidden />
        Opened from {label}. Edits save there, and nothing is kept here.
      </p>
      {edits.pending && <DirtyGuardBanner onCancel={edits.cancel} onConfirm={edits.confirm} />}
      <div className="flex min-h-0 min-w-0 flex-1">
        <DraftListPane
          drafts={list.drafts}
          loading={list.loading}
          error={list.error}
          search={search}
          selectedId={opened.selectedId}
          onSearchChange={setSearch}
          onSelect={edits.select}
          onRetry={list.reload}
        />
        <WorkerDraftPane
          opened={opened}
          source={source}
          kept={edits.kept}
          keepEdits={edits.keep}
          onSaved={list.reload}
        />
      </div>
    </div>
  );
}

interface PaneProps {
  opened: ReturnType<typeof useOpenDraft>;
  source: DraftSource;
  kept: KeptEdits | null;
  keepEdits: (edits: PendingEdits | null) => void;
  onSaved: () => void;
}

function WorkerDraftPane({ opened, source, kept, keepEdits, onSaved }: PaneProps) {
  const { draft, selectedId } = opened;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {opened.loading ? (
        <div role="status" className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Spinner />
          Loading draft…
        </div>
      ) : opened.error ? (
        <DraftLoadError error={opened.error} onRetry={selectedId ? () => opened.open(selectedId) : undefined} />
      ) : draft ? (
        <DraftDetailPane
          key={draft.id}
          source={source}
          draft={draft}
          initialEdits={kept?.draftId === draft.id ? kept.edits : undefined}
          onEditsChange={keepEdits}
          onDraftUpdated={opened.setDraft}
          onChanged={onSaved}
          onDirtyChange={noop}
        />
      ) : (
        <EmptyDetailState />
      )}
    </div>
  );
}

function noop() {}
