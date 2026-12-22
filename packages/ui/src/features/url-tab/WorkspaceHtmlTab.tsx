import { useLayoutEffect, useReducer, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { WorkspaceHtmlPreview } from '@qlan-ro/mainframe-types';
import { LiveHtmlFrame } from '@/features/chat/tools/html-preview/LiveHtmlFrame';
import { PreviewLoading } from '@/features/chat/tools/html-preview/PreviewLoading';
import { callWriting, useHtmlPreviewStatus } from '@/features/chat/tools/html-preview/use-html-preview-status';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { getWorkspaceHtmlPreview } from '@/lib/api/workspace-html';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { dismissFileLoadError, reportFileLoadError } from '@/lib/files/file-load-error';
import { useFileLoadRetry } from '@/lib/files/use-file-load-retry';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { desktopPreviewHtml } from './workspace-html-styles';
import { WorkspaceDocument } from './WorkspaceDocument';
import { WorkspaceHtmlToolbar } from './WorkspaceHtmlToolbar';

interface HtmlTabProps {
  tab: RunTab;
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
  const { projectId, chatId } = useActiveIdentity();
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
    const target = projectId ? { projectId, chatId, path } : { path };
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
  }, [attempt, projectId, chatId, errorKey, path, id, daemonId, scopeKey]);

  function loaded() {
    if (!isCurrent(tab) || state.status !== 'rendering' || state.signal.aborted) return;
    dismissFileLoadError(errorKey);
    setResult({ attempt, state: { ...state, status: 'ready' } });
  }

  function failed() {
    if (!isCurrent(tab) || !('signal' in state) || state.signal.aborted) return;
    setResult({
      attempt,
      state: reportFileLoadError(errorKey, path, 'Could not load the interactive report. Try reloading it.'),
    });
  }

  return { state, loaded, failed, reload };
}

function HtmlDocument({ tab, path }: { tab: RunTab; path: string }) {
  const { state, loaded, failed, reload } = useDocument(tab, path);
  const ready = state.status === 'ready';
  return (
    <>
      <WorkspaceHtmlToolbar
        path={path}
        verifiedPath={ready ? state.document.absolutePath : undefined}
        reload={reload}
      />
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
          <div role="alert" className="grid h-full place-items-center p-4 text-center text-sm wrap-anywhere text-fail">
            {state.message}
          </div>
        ) : (
          !ready && (
            <div
              role="status"
              className="absolute inset-0 flex items-center justify-center gap-2 bg-background text-sm text-muted-foreground"
            >
              <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />
              Loading document…
            </div>
          )
        )}
      </div>
    </>
  );
}

function WritingDocument({
  path,
  onFailure,
  ...live
}: Omit<Parameters<typeof LiveHtmlFrame>[0], 'title'> & { path: string }) {
  const [attempt, reload] = useReducer((n: number) => n + 1, 0);
  return (
    <>
      <WorkspaceHtmlToolbar path={path} writing reload={reload} />
      <div className="relative min-h-0 flex-1">
        <LiveHtmlFrame key={attempt} {...live} title={`Preview of ${path}`} onFailure={onFailure} />
      </div>
    </>
  );
}

/** The file as its chat's agent writes it, and the saved one the rest of the time. */
function HtmlTabBody({ tab, path }: { tab: RunTab; path: string }) {
  const active = useActiveIdentity().chatId;
  const chatId = tab.chatId ?? active;
  const bases = useActiveBasesStore((s) => s.bases);
  const status = useHtmlPreviewStatus(chatId);
  const [failed, setFailed] = useState<string>();
  if (!status)
    return (
      <>
        <WorkspaceHtmlToolbar path={path} reload={() => undefined} />
        <div className="relative min-h-0 flex-1">
          <PreviewLoading />
        </div>
      </>
    );
  const call = callWriting(status.live, path, bases);
  if (chatId && call && call !== failed)
    return (
      <WritingDocument key={call} chatId={chatId} toolCallId={call} path={path} onFailure={() => setFailed(call)} />
    );
  return <HtmlDocument tab={tab} path={path} />;
}

export function WorkspaceHtmlTab({ tab, visible }: HtmlTabProps) {
  const { projectId, chatId } = useActiveIdentity();
  const [opened, setOpened] = useState(visible);
  if (visible && !opened) setOpened(true);
  if (!opened || !tab.path) return null;
  return (
    <div className="absolute inset-0 flex flex-col" style={{ visibility: visible ? 'visible' : 'hidden' }}>
      <HtmlTabBody
        key={JSON.stringify([tab.id, tab.path, tab.daemonId, tab.scopeKey, projectId, chatId])}
        tab={tab}
        path={tab.path}
      />
    </div>
  );
}
