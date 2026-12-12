import { useCallback, useEffect, useState } from 'react';
import { getFileForView } from '@/lib/api/files';
import { getWorkspaceHtmlSource } from '@/lib/api/workspace-html';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { dismissFileLoadError, reportFileLoadError } from '@/lib/files/file-load-error';
import { isHtmlFile } from '@/lib/files/file-ref';
import { useFileLoadRetry } from '@/lib/files/use-file-load-retry';
import { useHost } from '@/lib/host';
import { useEditorStore } from '@/store/editor';

type LoadState =
  { status: 'loading' } | { status: 'ready'; value: string; external: boolean } | { status: 'error'; message: string };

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
) {
  if (isHtmlFile(path)) {
    const target = projectId ? { path, projectId, chatId } : { path };
    const { content, access } = await getWorkspaceHtmlSource(target, signal);
    return { content, external: access === 'external' };
  }
  if (projectId) return getFileForView(port, projectId, path, chatId);
  return { content: await host.fs.readFile(path), external: false };
}

function acceptSource(key: string, path: string, content: string | null, external: boolean): LoadState {
  if (content == null) return reportFileLoadError(key, path);
  dismissFileLoadError(key);
  if (external) return { status: 'ready', value: content, external };
  const store = useEditorStore.getState();
  const draft = store.getBuffer(key);
  if (!draft?.dirty) store.setBuffer(key, content, false);
  return { status: 'ready', value: draft?.dirty ? draft.value : content, external };
}

export function useEditorSource({ path, projectId, chatId, port }: FileRequest, key: string, openRequest?: number) {
  const [state, setState] = useState<LoadState>(() => {
    const cached = !isHtmlFile(path) && useEditorStore.getState().getBuffer(key);
    return cached ? { status: 'ready', value: cached.value, external: false } : { status: 'loading' };
  });
  const host = useHost();
  const retry = useFileLoadRetry(openRequest, state.status === 'error');
  const reload = useCallback(
    (value: string) => {
      useEditorStore.getState().setBuffer(key, value, false);
      setState({ status: 'ready', value, external: false });
    },
    [key],
  );

  useEffect(() => {
    if (!isHtmlFile(path) && useEditorStore.getState().getBuffer(key)) return;
    const controller = new AbortController();
    const daemonId = getActiveDaemon().id;
    const current = () => !controller.signal.aborted && getActiveDaemon().id === daemonId;
    void readSource({ path, projectId, chatId, port }, host, controller.signal)
      .then(({ content, external }) => {
        if (current()) setState(acceptSource(key, path, content, external));
      })
      .catch((error: unknown) => {
        if (!current()) return;
        setState(reportFileLoadError(key, path, error instanceof Error ? error.message : String(error)));
      });
    return () => controller.abort();
  }, [key, path, port, projectId, chatId, host, retry]);

  useEffect(
    () => () => {
      const store = useEditorStore.getState();
      const buffer = store.getBuffer(key);
      if (buffer && !buffer.dirty) store.clearBuffer(key);
    },
    [key],
  );
  return { state, reload };
}
