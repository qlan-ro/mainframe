import { useCallback, useEffect, useState } from 'react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { getExternalFile, getFileForView } from '@/lib/api/files';
import { getWorkspaceHtmlSource } from '@/lib/api/workspace-html';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { dismissFileLoadError, reportFileLoadError } from '@/lib/files/file-load-error';
import { isHtmlFile } from '@/lib/files/file-ref';
import { useFileLoadRetry } from '@/lib/files/use-file-load-retry';
import { htmlBufferKey, useEditorStore } from '@/store/editor';
import { useLayoutStore } from '@/store/layout';
import type { HtmlLocation } from '@/store/run-pane-file-tabs';

interface SourceTarget {
  bufferKey: string;
  writePath: string;
}

type LoadState =
  | { status: 'loading' }
  | ({ status: 'ready'; value: string; external: boolean; keptAt?: string } & SourceTarget)
  | { status: 'error'; message: string };

interface FileRequest {
  path: string;
  projectId?: string;
  chatId?: string;
  noProject: boolean;
  draftFolder: string | undefined;
  port: number;
}

interface TabRequest extends FileRequest {
  tabId: string;
  base?: string;
}

async function readSource(
  { path, projectId, chatId, noProject, draftFolder, port }: FileRequest,
  signal: AbortSignal,
): Promise<{ content: string | null; external: boolean; keptAt?: string; location?: HtmlLocation }> {
  const ownChat = noProject ? chatId : undefined;
  if (isHtmlFile(path)) {
    const target = projectId ? { path, projectId, chatId, folder: draftFolder } : { path, chatId: ownChat };
    const { content, ...location } = await getWorkspaceHtmlSource(target, signal);
    const keptAt = location.kept ? location.absolutePath : undefined;
    return { content, location, external: location.access === 'external', keptAt };
  }
  if (projectId) return getFileForView(port, projectId, path, folderScope(chatId, draftFolder));
  return { content: await getExternalFile(port, path, undefined, ownChat), external: true };
}

function htmlTarget({ access, absolutePath }: HtmlLocation, projectId?: string, base?: string): SourceTarget {
  const prefix = base && base.replace(/\/$/, '') + '/';
  const writePath = prefix && absolutePath.startsWith(prefix) ? absolutePath.slice(prefix.length) : absolutePath;
  return { writePath, bufferKey: htmlBufferKey(JSON.stringify([access, absolutePath]), projectId, base) };
}

function acceptSource(
  target: SourceTarget,
  key: string,
  path: string,
  content: string | null,
  external: boolean,
): LoadState {
  if (content == null) return reportFileLoadError(key, path);
  dismissFileLoadError(key);
  if (external) return { ...target, status: 'ready', value: content, external };
  const store = useEditorStore.getState();
  const draft = store.getBuffer(target.bufferKey);
  if (!draft?.dirty) store.setBuffer(target.bufferKey, content, false);
  return { ...target, status: 'ready', value: draft?.dirty ? draft.value : content, external };
}

export function useEditorSource(request: TabRequest, key: string, openRequest?: number) {
  const { path, projectId, chatId, noProject, draftFolder, port, tabId, base } = request;
  const resolveTab = useLayoutStore((s) => s.resolveHtmlTab);
  const [state, setState] = useState<LoadState>(() => {
    const cached = !isHtmlFile(path) && useEditorStore.getState().getBuffer(key);
    return cached
      ? { status: 'ready', bufferKey: key, writePath: path, value: cached.value, external: false }
      : { status: 'loading' };
  });
  const [again, setAgain] = useState(0);
  const retryLoad = useCallback(() => setAgain((count) => count + 1), []);
  const retry = useFileLoadRetry(openRequest, state.status === 'error');
  const bufferKey = state.status === 'ready' ? state.bufferKey : key;
  const writePath = state.status === 'ready' ? state.writePath : path;
  const reload = useCallback(
    (value: string) => {
      useEditorStore.getState().setBuffer(bufferKey, value, false);
      setState({ status: 'ready', bufferKey, writePath, value, external: false });
    },
    [bufferKey, writePath],
  );

  useEffect(() => {
    if (!isHtmlFile(path) && useEditorStore.getState().getBuffer(key)) return;
    const controller = new AbortController();
    const daemonId = getActiveDaemon().id;
    const current = () => !controller.signal.aborted && getActiveDaemon().id === daemonId;
    void readSource({ path, projectId, chatId, noProject, draftFolder, port }, controller.signal)
      .then(({ content, external, keptAt, location }) => {
        if (!current()) return;
        if (location && !resolveTab(tabId, path, location)) return;
        const target = location ? htmlTarget(location, projectId, base) : { bufferKey: key, writePath: path };
        const next = acceptSource(target, key, path, content, external);
        setState(next.status === 'ready' ? { ...next, keptAt } : next);
      })
      .catch((error: unknown) => {
        if (!current()) return;
        setState(reportFileLoadError(key, path, error instanceof Error ? error.message : String(error)));
      });
    return () => controller.abort();
  }, [key, path, port, projectId, chatId, noProject, draftFolder, retry, again, resolveTab, tabId, base]);

  useCleanBufferOnUnmount(bufferKey);
  return { state, reload, retryLoad, bufferKey, writePath };
}

function useCleanBufferOnUnmount(bufferKey: string) {
  useEffect(
    () => () => {
      const store = useEditorStore.getState();
      const buffer = store.getBuffer(bufferKey);
      if (buffer && !buffer.dirty) store.clearBuffer(bufferKey);
    },
    [bufferKey],
  );
}
