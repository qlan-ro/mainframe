/** Runs an HTML page's scripts on its worker's isolated preview, with only what the person allowed. */
import { CenteredState } from '@/features/shared/CenteredState';
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type {
  ArtifactPreviewPermissions,
  ArtifactPreviewTarget,
  OpenArtifactPreviewInput,
} from '@qlan-ro/mainframe-types';
import type { ArtifactPreviewsApi } from '@/lib/api/artifact-previews';
import { errorMessage } from './draft-files';
import { PagePermissions } from './PagePermissions';
import { useLeavePage } from './tab-context';
import { useSavedPageData } from './use-saved-page-data';

/** One version of an artifact that the person asked to run. */
export interface PageRun {
  previews: ArtifactPreviewsApi;
  target: ArtifactPreviewTarget;
  /** A published version's files, which the worker doesn't have. */
  bundle?: OpenArtifactPreviewInput['bundle'];
}

type OpenedPage = Awaited<ReturnType<ArtifactPreviewsApi['openPreview']>>;

function usePageStorage(
  frame: React.RefObject<HTMLIFrameElement | null>,
  previews: ArtifactPreviewsApi,
  target: ArtifactPreviewTarget,
  enabled: boolean,
  src?: string,
) {
  const [saveError, setSaveError] = useState('');
  const save = useCallback(
    async (data: Record<string, string | null>) => {
      await previews.savePreviewData(target, data);
      setSaveError('');
    },
    [previews, target],
  );
  const saveFailed = useCallback(
    (e: unknown) => setSaveError(`What this page saved couldn’t be kept. ${errorMessage(e, '')}`.trim()),
    [],
  );
  const saved = useSavedPageData(frame, save, saveFailed, enabled, src);
  return { saved, saveError, setSaveError };
}

function useOpenedPage(run: PageRun, path: string) {
  // Mounted per version and file. Reading that version again must not restart the page.
  const [{ previews, target, bundle }] = useState(run);
  const frame = useRef<HTMLIFrameElement>(null);
  const [page, setPage] = useState<OpenedPage>();
  const [allowed, setAllowed] = useState<ArtifactPreviewPermissions>();
  const [failure, setFailure] = useState('');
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
        if (current) setFailure(errorMessage(e, 'The worker didn’t answer'));
      },
    );
    return () => {
      current = false;
    };
  }, [previews, target, bundle, path, attempt]);
  return { frame, page, setPage, allowed, setAllowed, failure, setFailure, again, previews, target };
}

function useRunningPage(run: PageRun, path: string) {
  const { frame, page, setPage, allowed, setAllowed, failure, setFailure, again, previews, target } = useOpenedPage(
    run,
    path,
  );
  const [problem, setProblem] = useState('');
  const { saved, saveError, setSaveError } = usePageStorage(frame, previews, target, !!allowed?.savedData, page?.src);
  function restart() {
    setFailure('');
    setPage(undefined);
    again();
  }
  const leave = useLeavePage();
  function allow(next: ArtifactPreviewPermissions) {
    const revoke = (allowed?.network && !next.network) || (allowed?.actions && !next.actions);
    if (!next.savedData || revoke) return void change(next, !!revoke);
    leave(() => void change(next, false));
  }
  async function change(next: ArtifactPreviewPermissions, revoke: boolean) {
    setProblem('');
    setPage(undefined);
    setAllowed(next);
    if (!next.savedData) setSaveError('');
    try {
      const updated = previews.setPreviewPermissions(target, next);
      await Promise.all([updated, revoke && next.savedData && saved()]);
    } catch (e) {
      setProblem(errorMessage(e, 'Couldn’t change what this page may do.'));
    }
    restart();
  }
  return { frame, page, allowed, failure, problem: problem || saveError, restart: () => leave(restart), allow };
}

function Starting({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="absolute inset-0 flex bg-background">
      <CenteredState state="loading" message="Starting the page…" onRetry={onRetry} testId="artifact-run-retry" />
    </div>
  );
}

function Failed({ reason, onRetry }: { reason: string; onRetry: () => void }) {
  return (
    <div className="absolute inset-0 flex bg-background">
      <CenteredState
        state="failed"
        wrap
        message="This page couldn’t run"
        reason={reason}
        onRetry={onRetry}
        testId="artifact-run-retry"
      />
    </div>
  );
}

const SLOW_MS = 15_000;
const NOT_SHOWN = {
  blocked: 'This version of Mainframe can’t show pages from this worker. Update Mainframe, then try again.',
  slow: 'The page didn’t load. Check that the worker is still connected, then try again.',
};

/** Whether the frame shows its page. Browsers also report `load` for a frame they blocked. */
function useFrameState(src: string) {
  const [state, setState] = useState<'starting' | 'loaded' | 'slow' | 'blocked'>('starting');
  useLayoutEffect(() => {
    const timer = setTimeout(() => setState((now) => (now === 'starting' ? 'slow' : now)), SLOW_MS);
    function refused({ effectiveDirective, blockedURI }: SecurityPolicyViolationEvent) {
      if (effectiveDirective === 'frame-src' && blockedURI && src.startsWith(blockedURI)) setState('blocked');
    }
    document.addEventListener('securitypolicyviolation', refused);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('securitypolicyviolation', refused);
    };
  }, [src]);
  const loaded = useCallback(() => setState((now) => (now === 'blocked' ? now : 'loaded')), []);
  return { state, loaded };
}

interface FrameProps {
  page: OpenedPage;
  path: string;
  frame: React.Ref<HTMLIFrameElement>;
  onRetry: () => void;
}

function Frame({ page, path, frame, onRetry }: FrameProps) {
  const { state, loaded } = useFrameState(page.src);
  return (
    <>
      <iframe
        ref={frame}
        data-testid="html-preview-frame"
        title={`Interactive preview of ${path}`}
        sandbox={page.sandbox}
        referrerPolicy="no-referrer"
        src={page.src}
        onLoad={loaded}
        className="block size-full border-0 scheme-light [background-color:Canvas]"
      />
      {state === 'starting' && <Starting onRetry={onRetry} />}
      {(state === 'slow' || state === 'blocked') && <Failed reason={NOT_SHOWN[state]} onRetry={onRetry} />}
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
          <Failed reason={failure} onRetry={restart} />
        ) : page ? (
          <Frame key={page.src} page={page} path={path} frame={frame} onRetry={restart} />
        ) : (
          <Starting onRetry={restart} />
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
