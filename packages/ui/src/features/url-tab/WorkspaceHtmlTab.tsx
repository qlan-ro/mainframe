import { CenteredState } from '@/features/shared/CenteredState';
import { lazy, Suspense, useLayoutEffect, useReducer, useState, type ReactNode } from 'react';
import { ExternalLink, RotateCw, Search } from 'lucide-react';
import type { WorkspaceHtmlPreview } from '@qlan-ro/mainframe-types';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { getWorkspaceHtmlPreview } from '@/lib/api/workspace-html';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { dismissFileLoadError, reportFileLoadError } from '@/lib/files/file-load-error';
import { useFileLoadRetry } from '@/lib/files/use-file-load-retry';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { KeptFile } from '@/features/viewers/kept-file';
import { ViewerShell } from '@/features/viewers/ViewerShell';
import { useNativeFileAction } from '@/features/viewers/viewer-file-path';
import { textFacts } from '@/features/viewers/viewer-status';
import { reportPage } from '@/features/page-file/one-page';
import { PageFileItems } from '@/features/page-file/PageFileItems';
import { TabTool, ViewChoice } from '@/features/workspace-tab/TabButtons';
import { desktopPreviewHtml } from './workspace-html-styles';
import { WorkspaceDocument } from './WorkspaceDocument';

const EditorTab = lazy(() => import('@/features/editor/EditorTab').then((m) => ({ default: m.EditorTab })));

interface HtmlTabProps {
  tab: RunTab;
  active: boolean;
  visible: boolean;
}

type PreviewState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'rendering' | 'ready'; document: WorkspaceHtmlPreview; signal: AbortSignal };

function isCurrent(tab: Pick<RunTab, 'id' | 'path' | 'daemonId' | 'scopeKey'>) {
  return (
    tab.daemonId === getActiveDaemon().id &&
    (tab.scopeKey ?? null) === useActiveBasesStore.getState().scopeKey &&
    useLayoutStore.getState().run?.panes.some((pane) => pane.tabs.some((t) => t.id === tab.id && t.path === tab.path))
  );
}

function useDocument(tab: RunTab, path: string) {
  const { projectId, chatId, draftFolder, noProject } = useActiveIdentity();
  const { id, scopeKey, daemonId } = tab;
  const [result, setResult] = useState<{ attempt: number; state: PreviewState }>();
  const [refresh, reload] = useReducer((n: number) => n + 1, 0);
  const retry = useFileLoadRetry(tab.openRequest, result?.state.status === 'error');
  const attempt = refresh + retry;
  const state: PreviewState = result?.attempt === attempt ? result.state : { status: 'loading' };
  const errorKey = JSON.stringify([daemonId, scopeKey, id, path]);

  useLayoutEffect(() => {
    // A symlink may no longer point to the last document while this read is pending.
    useLayoutStore.getState().resolveHtmlTab(id, path, null);
    const controller = new AbortController();
    const target = projectId
      ? { projectId, chatId, folder: draftFolder, path }
      : { path, chatId: noProject ? chatId : undefined };
    const current = () => !controller.signal.aborted && isCurrent({ id, path, daemonId, scopeKey });
    void getWorkspaceHtmlPreview(target, controller.signal)
      .then((document) => {
        if (!current() || !useLayoutStore.getState().resolveHtmlTab(id, path, document)) return;
        const preview = 'srcDoc' in document ? { ...document, srcDoc: desktopPreviewHtml(document.srcDoc) } : document;
        setResult({
          attempt,
          state: { status: 'rendering', document: preview, signal: controller.signal },
        });
      })
      .catch((error: unknown) => {
        if (!current()) return;
        const message = error instanceof Error ? error.message : String(error);
        setResult({ attempt, state: reportFileLoadError(errorKey, path, message) });
      });
    return () => controller.abort();
  }, [attempt, projectId, chatId, draftFolder, noProject, errorKey, path, id, daemonId, scopeKey]);

  function loaded() {
    if (!isCurrent(tab) || state.status !== 'rendering' || state.signal.aborted) return;
    dismissFileLoadError(errorKey);
    setResult({ attempt, state: { ...state, status: 'ready' } });
  }

  function failed() {
    if (!isCurrent(tab) || !('signal' in state) || state.signal.aborted) return;
    setResult({
      attempt,
      state: reportFileLoadError(errorKey, path, 'The interactive report didn’t start'),
    });
  }

  return { state, loaded, failed, reload };
}

const words = (html: string) => {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  for (const hidden of body.querySelectorAll('script, style, template')) hidden.remove();
  return textFacts(body.textContent ?? '')[0];
};

const textOf = (document: WorkspaceHtmlPreview) => ('report' in document ? document.report.html : document.srcDoc);

const SEALED_PICTURE = 'The page is sealed off from the app, so it can’t be captured';

const fileOf = (document: WorkspaceHtmlPreview) =>
  'report' in document ? reportPage(document.report) : document.srcDoc;

function savedAs(path: string, document: WorkspaceHtmlPreview) {
  const [, title, ending] = /([^\\/]*)(\.html?)$/i.exec(path)!;
  return { title: title!, ending: ending!, content: () => fileOf(document) };
}

type SourceStart = 'find' | 'comment';
interface HtmlDocumentProps {
  tab: RunTab;
  path: string;
  view: ReactNode;
  /** What can’t be done on a sealed page starts in its source. */
  inSource: (start: SourceStart) => void;
}

function HtmlDocument({ tab, path, view, inSource }: HtmlDocumentProps) {
  const { state, loaded, failed, reload } = useDocument(tab, path);
  const ready = state.status === 'ready';
  return (
    <KeptFile value={'document' in state && state.document.kept ? state.document.absolutePath : undefined}>
      <ViewerShell
        path={path}
        comment={{
          hint: 'Comment on a line of the source',
          now: () => {
            inSource('comment');
            return true;
          },
        }}
        capture={{ off: SEALED_PICTURE }}
        menuItems={
          <PageFileItems
            testId="html-save"
            page={'document' in state ? savedAs(path, state.document) : undefined}
            reason="The page hasn’t loaded"
          />
        }
        facts={['document' in state && words(textOf(state.document))]}
        tools={
          <>
            {view}
            <TabTool
              worded
              icon={Search}
              label="Find"
              hint="Find in the source"
              testId="html-find"
              onClick={() => inSource('find')}
            />
            <TabTool icon={RotateCw} label="Reload" testId="html-reload" onClick={reload} />
            <OpenInBrowser verifiedPath={ready ? state.document.absolutePath : undefined} />
          </>
        }
      >
        <div className="relative min-h-0 flex-1">
          {'document' in state && (
            <WorkspaceDocument
              document={state.document}
              title={`Preview of ${tab.title}`}
              onReady={loaded}
              onFailure={failed}
            />
          )}
          {state.status === 'error' ? (
            <CenteredState
              state="failed"
              message="Couldn’t open this page"
              reason={state.message}
              onRetry={reload}
              testId="html-retry"
            />
          ) : (
            !ready && (
              <div className="absolute inset-0 bg-background">
                <CenteredState state="loading" message="Loading the page…" onRetry={reload} testId="html-retry" />
              </div>
            )
          )}
        </div>
      </ViewerShell>
    </KeptFile>
  );
}

function OpenInBrowser({ verifiedPath }: { verifiedPath?: string }) {
  const { disabledReason: reason, run } = useNativeFileAction(verifiedPath ?? null, 'browser');
  return (
    <TabTool
      icon={ExternalLink}
      label="Open in browser"
      testId="html-open-in-browser"
      disabledReason={reason ?? undefined}
      onClick={() => void run()}
    />
  );
}

/** An HTML file: its page (`html`) or its source (`code`), in one tab. */
export function WorkspaceHtmlTab({ tab, active, visible }: HtmlTabProps) {
  const { projectId, chatId } = useActiveIdentity();
  const [opened, setOpened] = useState(visible);
  const [start, setStart] = useState<SourceStart>();
  if (visible && !opened) setOpened(true);
  const source = tab.kind === 'code';
  // Once opened, the source stays mounted without its editor: it keeps the notes and what Undo knows.
  const [edited, setEdited] = useState(source);
  if (source && !edited) setEdited(true);
  const { path } = tab;
  if (!opened || !path) return null;

  function show(next: 'preview' | 'source', starting?: SourceStart) {
    setStart(starting);
    emitSurfaceIntent({ type: 'open-file', path: path!, resolved: true, source: next === 'source' || undefined });
  }
  const view = <ViewChoice value={source ? 'source' : 'preview'} onChange={(next) => show(next)} testId="html" />;
  return (
    <div className="absolute inset-0 flex flex-col" style={{ visibility: visible ? 'visible' : 'hidden' }}>
      {edited && (
        <div className="absolute inset-0" hidden={!source}>
          <Suspense fallback={<CenteredState state="loading" message="Loading…" onRetry={null} />}>
            <EditorTab
              active={active && source}
              tabId={tab.id}
              path={path}
              openRequest={tab.openRequest}
              view={view}
              start={start}
              onStarted={() => setStart(undefined)}
            />
          </Suspense>
        </div>
      )}
      {!source && (
        <HtmlDocument
          key={JSON.stringify([tab.id, path, tab.daemonId, tab.scopeKey, projectId, chatId])}
          tab={tab}
          path={path}
          view={view}
          inSource={(starting) => show('source', starting)}
        />
      )}
    </div>
  );
}
