import { type Ref, useImperativeHandle, useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircleIcon, LockIcon, RefreshCwIcon, XIcon } from 'lucide-react';
import {
  type ArtifactDraft,
  type ArtifactDraftSummary,
  getArtifactDraft,
  listArtifactDrafts,
} from '@/lib/api/artifacts';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { available } from './availability';
import { useLibraryAccess, SharedLibrary, PublishDraft } from './SharedLibrary';
import { Spinner } from '@/components/ui/spinner';
import { CaptureDraftView } from './CaptureDraftView';
import { DraftDetailPane } from './DraftDetailPane';
import { DirtyGuardBanner, EmptyDetailState } from './DraftDetailParts';
import { DraftListPane } from './DraftListPane';
import { errorMessage } from './draft-files';

export interface ArtifactLibraryProps {
  projectId: string;
  chatId?: string;
  initialDraftId?: string;
  initialVersion?: { artifactId: string; version?: number };
  dismiss?: Ref<() => void>;
  onClose: () => void;
  onChanged: () => void;
}

type PendingNavigation =
  { kind: 'draft'; draftId: string } | { kind: 'capture' | 'browse' | 'shared' } | { kind: 'close' };

export function ArtifactLibrary({
  dismiss,
  projectId,
  chatId,
  initialDraftId,
  initialVersion,
  onClose,
  onChanged,
}: ArtifactLibraryProps) {
  const [drafts, setDrafts] = useState<ArtifactDraftSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const access = useLibraryAccess(projectId);
  const [mode, setMode] = useState<'browse' | 'capture' | 'shared'>(initialVersion ? 'shared' : 'browse');
  const [selectedId, setSelectedId] = useState<string | null>(initialDraftId ?? null);
  const [activeDraft, setActiveDraft] = useState<ArtifactDraft | null>(null);
  const [draftLoading, setDraftLoading] = useState(Boolean(initialDraftId));
  const [draftError, setDraftError] = useState<string | null>(null);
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
    if (dirty) {
      setPendingNav(nav);
      return;
    }
    executeNav(nav);
  };

  const handleDraftUpdated = (updated: ArtifactDraft) => {
    setActiveDraft(updated);
    const { id, projectId, title, entrypoint, revision, createdAt, updatedAt, base } = updated;
    const summary = { id, projectId, title, entrypoint, revision, createdAt, updatedAt, base };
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
        {access ? (
          <Tabs
            value={mode === 'shared' ? 'shared' : 'browse'}
            onValueChange={(value) => requestNav({ kind: value === 'shared' ? 'shared' : 'browse' })}
          >
            <TabsList aria-label="Artifact library">
              <TabsTrigger value="browse">
                <LockIcon />
                Private drafts
              </TabsTrigger>
              <TabsTrigger value="shared" data-testid="library-shared">
                Shared
              </TabsTrigger>
            </TabsList>
          </Tabs>
        ) : (
          <div className="flex min-w-0 items-center gap-2">
            <LockIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <h2 className="truncate text-title font-semibold text-foreground">Private artifact library</h2>
          </div>
        )}
        <div className="flex items-center gap-2">
          {access && activeDraft && available(activeDraft, access) && (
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

      {pendingNav && <DirtyGuardBanner onConfirm={() => executeNav(pendingNav)} onCancel={() => setPendingNav(null)} />}

      {mode === 'shared' && access ? (
        <SharedLibrary
          initialVersion={initialVersion}
          key={access.project.membershipId}
          projectId={projectId}
          access={access}
          onDraft={handleCaptured}
          onChanged={onChanged}
        />
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1">
          <DraftListPane
            drafts={drafts.filter((row) => available(row, access))}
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
              <div className="flex flex-1 items-center justify-center p-6">
                <Alert variant="fail" data-testid="artifact-library-draft-error" className="max-w-md">
                  <AlertCircleIcon className="size-4" />
                  <AlertTitle>Couldn’t load draft</AlertTitle>
                  <AlertDescription>
                    <p>{draftError}</p>
                    {selectedId && (
                      <Button
                        size="xs"
                        variant="outline"
                        data-testid="artifact-library-draft-retry"
                        onClick={() => void loadDraft(selectedId)}
                      >
                        <RefreshCwIcon className="size-3" />
                        Retry
                      </Button>
                    )}
                  </AlertDescription>
                </Alert>
              </div>
            ) : activeDraft && !available(activeDraft, access) ? (
              <p className="p-4 text-sm text-muted-foreground" role="status">
                Project access is required to open this draft.
              </p>
            ) : activeDraft ? (
              <DraftDetailPane
                key={activeDraft.id}
                projectId={projectId}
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
