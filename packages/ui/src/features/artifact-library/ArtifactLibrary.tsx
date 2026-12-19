import { type Ref, useImperativeHandle, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { XIcon } from 'lucide-react';
import {
  type ArtifactDraft,
  type ArtifactDraftSummary,
  getArtifactDraft,
  listArtifactDrafts,
} from '@/lib/api/artifacts';
import { Button } from '@/components/ui/button';
import { available, useDraftVisibility } from './availability';
import { useLibraryAccess, SharedLibrary, PublishDraft } from './SharedLibrary';
import { Spinner } from '@/components/ui/spinner';
import { CaptureDraftView } from './CaptureDraftView';
import { DraftDetailPane } from './DraftDetailPane';
import { DirtyGuardBanner, DraftLoadError, EmptyDetailState } from './DraftDetailParts';
import { DraftListPane } from './DraftListPane';
import { errorMessage } from './draft-files';
import { localDraftSource } from './draft-source';
import { DraftWorkerPicker } from './DraftWorkerPicker';
import { useDraftLinks } from './linked-workers';
import { WorkerLibrary } from './WorkerLibrary';
import { LibraryTitle } from './LibraryTitle';
import { useActiveWorkerId, workerLabel } from '@/features/projects/placement/worker-client';

export interface ArtifactLibraryProps {
  projectId: string;
  chatId?: string;
  initialDraftId?: string;
  initialVersion?: { artifactId: string; version?: number };
  /** A linked personal worker whose drafts open first. */
  initialWorker?: string;
  dismiss?: Ref<() => void>;
  onClose: () => void;
  onChanged: () => void;
}

type PendingNavigation =
  | { kind: 'draft'; draftId: string }
  | { kind: 'capture' | 'browse' | 'shared' }
  | { kind: 'worker'; workerId: string | null }
  | { kind: 'close' };

export function ArtifactLibrary({
  dismiss,
  projectId,
  chatId,
  initialDraftId,
  initialVersion,
  initialWorker,
  onClose,
  onChanged,
}: ArtifactLibraryProps) {
  const activeId = useActiveWorkerId();
  const links = useDraftLinks(projectId);
  const [link, setLink] = useState(() => links.find((l) => l.workerId === initialWorker));
  const choices = link && !links.some((l) => l.workerId === link.workerId) ? [...links, link] : links;
  const local = useMemo(() => localDraftSource(projectId), [projectId]);
  const [drafts, setDrafts] = useState<ArtifactDraftSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const access = useLibraryAccess(projectId);
  const visible = useDraftVisibility(projectId);
  const [mode, setMode] = useState<'browse' | 'capture' | 'shared'>(initialVersion ? 'shared' : 'browse');
  const [selectedId, setSelectedId] = useState<string | null>(initialDraftId ?? null);
  const [activeDraft, setActiveDraft] = useState<ArtifactDraft | null>(null);
  const [draftLoading, setDraftLoading] = useState(Boolean(initialDraftId));
  const [draftError, setDraftError] = useState<string | null>(null);
  const blocked = activeDraft && !visible(activeDraft);
  const [dirty, setDirty] = useState(false);
  const [pendingNav, setPendingNav] = useState<PendingNavigation | null>(null);

  const loadSeqRef = useRef(0);

  const fetchList = useCallback(() => {
    return listArtifactDrafts(projectId)
      .then(setDrafts, (err: unknown) => setListError(errorMessage(err, 'Could not load private artifact drafts.')))
      .finally(() => setListLoading(false));
  }, [projectId]);

  function retryList() {
    setListLoading(true);
    setListError(null);
    void fetchList();
  }

  const fetchDraft = useCallback(
    (draftId: string) => {
      const seq = ++loadSeqRef.current;
      return getArtifactDraft(projectId, draftId)
        .then(
          (doc) => {
            if (seq !== loadSeqRef.current) return;
            setActiveDraft(doc);
            setDirty(false);
          },
          (err: unknown) => {
            if (seq !== loadSeqRef.current) return;
            setActiveDraft(null);
            setDraftError(errorMessage(err, 'Could not load this draft.'));
          },
        )
        .finally(() => {
          if (seq === loadSeqRef.current) setDraftLoading(false);
        });
    },
    [projectId],
  );

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  useEffect(() => {
    if (initialDraftId) void fetchDraft(initialDraftId);
  }, [initialDraftId, fetchDraft]);

  function loadDraft(draftId: string) {
    setSelectedId(draftId);
    setMode('browse');
    setActiveDraft(null);
    setDraftLoading(true);
    setDraftError(null);
    void fetchDraft(draftId);
  }

  const executeNav = (nav: PendingNavigation) => {
    setPendingNav(null);
    setDirty(false);
    if (nav.kind === 'close') {
      onClose();
    } else if (nav.kind === 'worker') {
      executeNav({ kind: 'browse' });
      setLink(links.find((l) => l.workerId === nav.workerId));
    } else if (nav.kind === 'draft') {
      void loadDraft(nav.draftId);
    } else {
      ++loadSeqRef.current;
      setDraftLoading(false);
      setMode(nav.kind);
      setSelectedId(null);
      setActiveDraft(null);
      setDraftError(null);
    }
  };

  const requestNav = (nav: PendingNavigation) => {
    if (dirty && !blocked) {
      setPendingNav(nav);
      return;
    }
    executeNav(nav);
  };

  const handleDraftUpdated = (updated: ArtifactDraft) => {
    setActiveDraft(updated);
    const { id, projectId, title, entrypoint, revision, createdAt, updatedAt, base, locallyCreated } = updated;
    const summary = { id, projectId, title, entrypoint, revision, createdAt, updatedAt, base, locallyCreated };
    setDrafts((prev) => {
      const exists = prev.some((d) => d.id === updated.id);
      return exists ? prev.map((d) => (d.id === updated.id ? summary : d)) : [summary, ...prev];
    });
  };

  useImperativeHandle(dismiss, () => () => requestNav({ kind: 'close' }));
  const handleCaptured = (created: ArtifactDraft) => {
    handleDraftUpdated(created);
    setSelectedId(created.id);
    setMode('browse');
    setDraftError(null);
    setDirty(false);
    onChanged();
  };

  return (
    <section
      aria-label="Artifact library"
      data-testid="artifact-library"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3">
        <LibraryTitle tabs={access !== null} mode={mode} onTab={(kind) => requestNav({ kind })} />
        <div className="flex items-center gap-2">
          {mode !== 'shared' && choices.length > 0 && (
            <DraftWorkerPicker
              activeId={activeId}
              links={choices}
              value={link?.workerId ?? null}
              onChange={(workerId) => requestNav({ kind: 'worker', workerId })}
            />
          )}
          {access && !link && activeDraft && available(activeDraft, access) && (
            <PublishDraft
              key={access.project.membershipId + activeDraft.id}
              access={access}
              draft={activeDraft}
              disabled={dirty || draftLoading}
              onUpdate={handleCaptured}
            />
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Close artifact library"
            data-testid="artifact-library-close"
            onClick={() => requestNav({ kind: 'close' })}
          >
            <XIcon className="size-4" />
          </Button>
        </div>
      </header>

      {pendingNav && !blocked && (
        <DirtyGuardBanner onConfirm={() => executeNav(pendingNav)} onCancel={() => setPendingNav(null)} />
      )}

      {mode === 'shared' && access ? (
        <SharedLibrary
          initialVersion={initialVersion}
          key={access.project.membershipId}
          projectId={projectId}
          access={access}
          onDraft={handleCaptured}
          onChanged={onChanged}
        />
      ) : link ? (
        <WorkerLibrary
          key={link.workerId + link.projectId}
          activeId={activeId}
          projectId={projectId}
          link={link}
          label={workerLabel(link.workerId)}
          onDirtyChange={setDirty}
        />
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1">
          <DraftListPane
            drafts={drafts.filter(visible)}
            loading={listLoading}
            error={listError}
            search={search}
            selectedId={selectedId}
            onSearchChange={setSearch}
            onSelect={(draftId) => {
              if (draftId === selectedId && mode === 'browse') return;
              requestNav({ kind: 'draft', draftId });
            }}
            onRetry={retryList}
            onStartCapture={() => requestNav({ kind: 'capture' })}
          />

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {mode === 'capture' ? (
              <CaptureDraftView
                projectId={projectId}
                chatId={chatId}
                onCaptured={handleCaptured}
                onCancel={() => setMode('browse')}
              />
            ) : draftLoading ? (
              <div
                data-testid="artifact-library-draft-loading"
                className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"
              >
                <Spinner />
                Loading draft…
              </div>
            ) : draftError ? (
              <DraftLoadError error={draftError} onRetry={selectedId ? () => loadDraft(selectedId) : undefined} />
            ) : blocked ? (
              <p className="p-4 text-sm text-muted-foreground" role="status">
                Project access is required to open this draft.
              </p>
            ) : activeDraft ? (
              <DraftDetailPane
                key={activeDraft.id}
                source={local}
                draft={activeDraft}
                onDraftUpdated={handleDraftUpdated}
                onChanged={onChanged}
                onDirtyChange={setDirty}
              />
            ) : (
              <EmptyDetailState onStartCapture={() => requestNav({ kind: 'capture' })} />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
