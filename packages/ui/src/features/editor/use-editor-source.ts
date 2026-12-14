import { useCallback, useEffect, useState } from 'react';
import { getFileForView } from '@/lib/api/files';
import { getWorkspaceHtmlSource } from '@/lib/api/workspace-html';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { daemonScopedKey } from '@/lib/daemon/daemon-scoped-storage';
import { dismissFileLoadError, reportFileLoadError } from '@/lib/files/file-load-error';
import { isHtmlFile } from '@/lib/files/file-ref';
import { useFileLoadRetry } from '@/lib/files/use-file-load-retry';
import { useHost } from '@/lib/host';
import { useEditorStore } from '@/store/editor';
import { useLayoutStore } from '@/store/layout';
import type { HtmlLocation } from '@/store/run-pane-file-tabs';

interface SourceTarget {
  bufferKey: string;
  writePath: string;
}

type LoadState =
  | { status: 'loading' }
  | ({ status: 'ready'; value: string; external: boolean } & SourceTarget)
  | { status: 'error'; message: string };

interface FileRequest {
  path: string;
  projectId?: string;
  chatId?: string;
  port: number;
}

async function readSource(
  { path, projectId, chatId, port }: FileRequest,
  host: ReturnType<typeof useHost>,
  signal: AbortSignal,
): Promise<{ content: string | null; external: boolean; location?: HtmlLocation }> {
  if (isHtmlFile(path)) {
    const target = projectId ? { path, projectId, chatId } : { path };
    const { content, ...location } = await getWorkspaceHtmlSource(target, signal);
    return { content, location, external: location.access === 'external' };
  }
  if (projectId) return getFileForView(port, projectId, path, chatId);
  return { content: await host.fs.readFile(path), external: false };
}

function htmlTarget({ access, absolutePath }: HtmlLocation, projectId?: string, base?: string): SourceTarget {
  const prefix = base && base.replace(/\/$/, '') + '/';
  const writePath = prefix && absolutePath.startsWith(prefix) ? absolutePath.slice(prefix.length) : absolutePath;
  return { writePath, bufferKey: daemonScopedKey(JSON.stringify([projectId, base, access, absolutePath])) };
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

export function useEditorSource(
  { path, projectId, chatId, port, tabId, base }: FileRequest & { tabId: string; base?: string },
  key: string,
  openRequest?: number,
) {
  const resolveTab = useLayoutStore((s) => s.resolveHtmlTab);
  const [state, setState] = useState<LoadState>(() => {
    const cached = !isHtmlFile(path) && useEditorStore.getState().getBuffer(key);
    return cached
      ? { status: 'ready', bufferKey: key, writePath: path, value: cached.value, external: false }
      : { status: 'loading' };
  });
  const host = useHost();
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
    void readSource({ path, projectId, chatId, port }, host, controller.signal)
      .then(({ content, external, location }) => {
        if (!current()) return;
        if (location && !resolveTab(tabId, path, location)) return;
        const target = location ? htmlTarget(location, projectId, base) : { bufferKey: key, writePath: path };
        setState(acceptSource(target, key, path, content, external));
      })
      .catch((error: unknown) => {
        if (!current()) return;
        setState(reportFileLoadError(key, path, error instanceof Error ? error.message : String(error)));
      });
    return () => controller.abort();
  }, [key, path, port, projectId, chatId, host, retry, resolveTab, tabId, base]);

  useCleanBufferOnUnmount(bufferKey);
  return { state, reload, bufferKey, writePath };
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
