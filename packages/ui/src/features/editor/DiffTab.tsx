/**
 * DiffTab — renders a side-by-side diff for a 'diff' kind tab.
 *
 * Two modes:
 *  1. Pre-resolved: caller passes `original`/`modified` directly (e.g. chat tool card).
 *  2. Path-only: no sides provided → fetches HEAD-vs-working via getWorkingDiff.
 *     Empty both sides (untracked/clean file) → "No diff available".
 *
 * Content is derived from state so re-opening a diff with new content can never
 * show stale sides.
 *
 * data-testid: "diff-tab" on root.
 */
import { CenteredState } from '@/features/shared/CenteredState';
import { useCallback, useEffect, useState } from 'react';
import { inferLanguage } from '@/lib/editor/file-types';
import { errorMessage } from '@/lib/error-message';
import { getWorkingDiff } from '@/lib/api/git';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { CmDiffEditorWithComments } from './inline-comments/CmDiffEditorWithComments';
import { ViewerShell } from '@/features/viewers/ViewerShell';
import type { DiffStats } from './CmDiffEditor';
import { DiffTools, LineCounts } from './DiffTools';
import { EDITOR_COMMENT } from './EditorFind';

interface DiffTabProps {
  path: string;
  /** Pre-resolved original (base) text. When omitted, fetches HEAD-vs-working. */
  original?: string;
  /** Pre-resolved modified (changed) text. When omitted, fetches HEAD-vs-working. */
  modified?: string;
}

type FetchState =
  | { status: 'loading' }
  | { status: 'ready'; original: string; modified: string }
  | { status: 'unavailable' }
  | { status: 'failed'; reason: string };

export function DiffTab({ path, original: origProp, modified: modProp }: DiffTabProps) {
  const port = useDaemonPort();
  const { projectId, chatId, draftFolder } = useActiveIdentity();
  const [changeCount, setChangeCount] = useState(0);
  const [place, setPlace] = useState<number | null>(null);
  const [stats, setStats] = useState<DiffStats>();

  // When both sides are pre-resolved, skip the fetch entirely.
  const hasPreResolved = origProp !== undefined && modProp !== undefined;

  const [fetchState, setFetchState] = useState<FetchState>(() => {
    if (origProp !== undefined && modProp !== undefined) {
      return { status: 'ready', original: origProp, modified: modProp };
    }
    return { status: 'loading' };
  });

  const [attempt, setAttempt] = useState(0);
  const retry = () => setAttempt((n) => n + 1);

  // When pre-resolved props change on an already-mounted component, sync fetchState.
  // The key on the editor below then remounts it, as it reports its change count on mount.
  useEffect(() => {
    if (!hasPreResolved) return;
    setFetchState({ status: 'ready', original: origProp!, modified: modProp! });
  }, [hasPreResolved, origProp, modProp]);

  useEffect(() => {
    if (hasPreResolved) return;
    if (!projectId) {
      setFetchState({ status: 'unavailable' });
      return;
    }

    let cancelled = false;
    setFetchState({ status: 'loading' });

    getWorkingDiff(port, projectId, path, { chatId, folder: draftFolder })
      .then((result) => {
        if (cancelled) return;
        if (!result.original && !result.modified) {
          setFetchState({ status: 'unavailable' });
        } else {
          setFetchState({ status: 'ready', original: result.original, modified: result.modified });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn('[DiffTab] working-diff fetch failed', path, err);
        setFetchState({ status: 'failed', reason: errorMessage(err) });
      });

    return () => {
      cancelled = true;
    };
  }, [hasPreResolved, port, projectId, path, chatId, draftFolder, attempt]);

  // CmDiffEditor reports the chunk count synchronously after its MergeView
  // mounts so the header stays correct without polling a global singleton.
  const handleChunksChange = useCallback((count: number) => {
    setChangeCount(count);
    setPlace(null);
  }, []);

  if (fetchState.status === 'unavailable') {
    return (
      <div data-testid="diff-tab" className="h-full">
        <CenteredState state="empty" message="This file has no uncommitted changes." />
      </div>
    );
  }

  if (fetchState.status === 'failed') {
    return (
      <div data-testid="diff-tab" className="h-full">
        <CenteredState
          state="failed"
          message="Couldn’t load the changes"
          reason={fetchState.reason}
          onRetry={retry}
          testId="diff-tab-retry"
        />
      </div>
    );
  }

  if (fetchState.status === 'loading') {
    return (
      <div data-testid="diff-tab" className="h-full">
        <CenteredState state="loading" message="Loading the changes…" onRetry={retry} testId="diff-tab-retry" />
      </div>
    );
  }

  const { original, modified } = fetchState;

  return (
    <div data-testid="diff-tab" className="flex h-full flex-col overflow-hidden">
      <ViewerShell
        path={path}
        tools={<DiffTools path={path} count={changeCount} onStep={setPlace} />}
        comment={EDITOR_COMMENT}
        facts={[
          stats && <LineCounts key="lines" {...stats} />,
          place ? `change ${place} of ${changeCount}` : `${changeCount} change${changeCount === 1 ? '' : 's'}`,
        ]}
      >
        <CmDiffEditorWithComments
          key={`${original}\x00${modified}`}
          original={original}
          modified={modified}
          language={inferLanguage(path)}
          path={path}
          filePath={path}
          readOnly
          onChunksChange={handleChunksChange}
          onStats={setStats}
        />
      </ViewerShell>
    </div>
  );
}
