/** Runs an HTML page's scripts on its worker's isolated preview, with only what the person allowed. */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type {
  ArtifactPreviewPermissions,
  ArtifactPreviewTarget,
  OpenArtifactPreviewInput,
} from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import type { ArtifactPreviewsApi } from '@/lib/api/artifact-previews';
import { errorMessage } from './draft-files';
import { PagePermissions } from './PagePermissions';
import { useSavedPageData } from './use-saved-page-data';

/** One version of an artifact that the person asked to run. */
export interface PageRun {
  previews: ArtifactPreviewsApi;
  target: ArtifactPreviewTarget;
  /** A published version's files, which the worker doesn't have. */
  bundle?: OpenArtifactPreviewInput['bundle'];
}

type OpenedPage = Awaited<ReturnType<ArtifactPreviewsApi['openPreview']>>;

function useRunningPage(run: PageRun, path: string) {
  // Mounted per version and file. Reading that version again must not restart the page.
  const [{ previews, target, bundle }] = useState(run);
  const frame = useRef<HTMLIFrameElement>(null);
  const [page, setPage] = useState<OpenedPage>();
  const [allowed, setAllowed] = useState<ArtifactPreviewPermissions>();
  const [failure, setFailure] = useState('');
  const [problem, setProblem] = useState('');
  const [attempt, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let current = true;
    previews.openPreview(target, { path, bundle }).then(
      (opened) => {
        if (!current) return;
        setPage(opened);
        setAllowed(opened.permissions);
      },
      (e: unknown) => {
        if (current) setFailure(errorMessage(e, 'Try again.'));
      },
    );
    return () => {
      current = false;
    };
  }, [previews, target, bundle, path, attempt]);
  const save = useCallback(
    (data: Record<string, string>) => previews.savePreviewData(target, data),
    [previews, target],
  );
  const saveFailed = useCallback(
    (e: unknown) => setProblem(`What this page saved couldn’t be kept. ${errorMessage(e, '')}`.trim()),
    [],
  );
  const saved = useSavedPageData(frame, save, saveFailed);
  function restart() {
    setFailure('');
    setPage(undefined);
    again();
  }
  async function allow(next: ArtifactPreviewPermissions) {
    setProblem('');
    // The page stops first: it must not run on with what is being taken away.
    setPage(undefined);
    setAllowed(next);
    try {
      await saved();
      await previews.setPreviewPermissions(target, next);
    } catch (e) {
      setProblem(errorMessage(e, 'Couldn’t change what this page may do.'));
    }
    restart();
  }
  return { frame, page, allowed, failure, problem, restart, allow };
}

function Starting() {
  return (
    <div
      role="status"
      className="absolute inset-0 flex items-center justify-center gap-2 bg-background text-sm text-muted-foreground"
    >
      <Spinner />
      Starting the page…
    </div>
  );
}

function Frame({ page, path, frame }: { page: OpenedPage; path: string; frame: React.Ref<HTMLIFrameElement> }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <iframe
        ref={frame}
        data-testid="html-preview-frame"
        title={`Interactive preview of ${path}`}
        sandbox={page.sandbox}
        referrerPolicy="no-referrer"
        src={page.src}
        onLoad={() => setLoaded(true)}
        className="block size-full border-0 scheme-light [background-color:Canvas]"
      />
      {!loaded && <Starting />}
    </>
  );
}

export function RunningPage({ run, path }: { run: PageRun; path: string }) {
  const { frame, page, allowed, failure, problem, restart, allow } = useRunningPage(run, path);
  const { kind, version } = run.target;
  return (
    <div className="flex size-full flex-col">
      <div className="relative min-h-0 flex-1">
        {failure ? (
          <div role="alert" className="grid size-full place-content-center justify-items-center gap-2 p-4 text-sm">
            <p>This page couldn’t run.</p>
            <p className="text-muted-foreground">{failure}</p>
            <Button size="xs" variant="outline" data-testid="artifact-run-retry" onClick={restart}>
              Try again
            </Button>
          </div>
        ) : page ? (
          <Frame key={page.src} page={page} path={path} frame={frame} />
        ) : (
          <Starting />
        )}
      </div>
      {allowed && (
        <PagePermissions
          allowed={allowed}
          scope={
            kind === 'draft' ? 'this draft until it changes' : `v${version}. A new version starts with everything off`
          }
          disabled={!page}
          problem={problem}
          onAllow={(next) => void allow(next)}
        />
      )}
    </div>
  );
}
