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
  dismiss?: Ref<() => void>;
  onClose: () => void;
  onChanged: () => void;
}

type PendingNavigation = { kind: 'draft'; draftId: string } | { kind: 'capture' } | { kind: 'close' };

function toSummary(draft: ArtifactDraft): ArtifactDraftSummary {
  return {
    id: draft.id,
    projectId: draft.projectId,
    title: draft.title,
    entrypoint: draft.entrypoint,
    revision: draft.revision,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
  };
}

export function ArtifactLibrary({
  dismiss,
  projectId,
  chatId,
  initialDraftId,
  onClose,
  onChanged,
}: ArtifactLibraryProps) {
  const [drafts, setDrafts] = useState<ArtifactDraftSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [mode, setMode] = useState<'browse' | 'capture'>('browse');
  const [selectedId, setSelectedId] = useState<string | null>(initialDraftId ?? null);
  const [activeDraft, setActiveDraft] = useState<ArtifactDraft | null>(null);
  const [draftLoading, setDraftLoading] = useState(Boolean(initialDraftId));
  const [draftError, setDraftError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pendingNav, setPendingNav] = useState<PendingNavigation | null>(null);

  const loadSeqRef = useRef(0);

  const retryList = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      setDrafts(await listArtifactDrafts(projectId));
    } catch (err) {
      setListError(errorMessage(err, 'Could not load private artifact drafts.'));
    } finally {
      setListLoading(false);
    }
  }, [projectId]);

  const loadDraft = useCallback(
    async (draftId: string) => {
      const seq = ++loadSeqRef.current;
      setSelectedId(draftId);
      setMode('browse');
      setDraftLoading(true);
      setDraftError(null);
      try {
        const doc = await getArtifactDraft(projectId, draftId);
        if (seq !== loadSeqRef.current) return;
        setActiveDraft(doc);
        setDirty(false);
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setActiveDraft(null);
        setDraftError(errorMessage(err, 'Could not load this draft.'));
      } finally {
        if (seq === loadSeqRef.current) setDraftLoading(false);
      }
    },
    [projectId],
  );

  useEffect(() => {
    let cancelled = false;
    listArtifactDrafts(projectId)
      .then((rows) => {
        if (cancelled) return;
        setDrafts(rows);
        setListError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setListError(errorMessage(err, 'Could not load private artifact drafts.'));
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    if (!initialDraftId) return;
    const seq = ++loadSeqRef.current;
    getArtifactDraft(projectId, initialDraftId)
      .then((doc) => {
        if (seq !== loadSeqRef.current) return;
        setActiveDraft(doc);
        setDraftError(null);
        setDirty(false);
      })
      .catch((err) => {
        if (seq !== loadSeqRef.current) return;
        setActiveDraft(null);
        setDraftError(errorMessage(err, 'Could not load this draft.'));
      })
      .finally(() => {
        if (seq === loadSeqRef.current) setDraftLoading(false);
      });
  }, [initialDraftId, projectId]);

  const executeNav = (nav: PendingNavigation) => {
    setPendingNav(null);
    setDirty(false);
    if (nav.kind === 'close') {
      onClose();
    } else if (nav.kind === 'capture') {
      setMode('capture');
      setSelectedId(null);
      setActiveDraft(null);
      setDraftError(null);
    } else {
      void loadDraft(nav.draftId);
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
    const summary = toSummary(updated);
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
      aria-label="Private artifact library"
      data-testid="artifact-library"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <LockIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <h2 className="truncate text-title font-semibold text-foreground">Private artifact library</h2>
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Close artifact library"
          data-testid="artifact-library-close"
          onClick={() => requestNav({ kind: 'close' })}
        >
          <XIcon className="size-4" />
        </Button>
      </header>

      {pendingNav && <DirtyGuardBanner onConfirm={() => executeNav(pendingNav)} onCancel={() => setPendingNav(null)} />}

      <div className="flex min-h-0 min-w-0 flex-1">
        <DraftListPane
          drafts={drafts}
          loading={listLoading}
          error={listError}
          search={search}
          selectedId={selectedId}
          onSearchChange={setSearch}
          onSelect={(draftId) => {
            if (draftId === selectedId && mode === 'browse') return;
            requestNav({ kind: 'draft', draftId });
          }}
          onRetry={() => void retryList()}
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
    </section>
  );
}
