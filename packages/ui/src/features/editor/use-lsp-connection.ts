/** Keeps the open document's language server connected, and connects again after its socket closes. */
import { useEffect, useState } from 'react';
import { folderScope, type GitScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { lspClientManager, initLspPort } from '@/lib/lsp';

const RETRY_MS = [1000, 2000, 5000, 10_000, 30_000];
/** A server that crashes sooner than this keeps waiting longer between tries. */
const STEADY_MS = 30_000;

interface Target {
  projectId: string;
  language: string;
  projectPath: string;
  scope: string | GitScope | undefined;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The open connection's end, wrapped so that awaiting this doesn't await that. No `closed` when unreachable. */
async function connect({ projectId, language, projectPath, scope }: Target, isCurrent: () => boolean) {
  if (!lspClientManager.hasClient(projectId, language)) {
    // Idempotent, and it fixes the startup race with the app's own call.
    await initLspPort();
    if (!isCurrent()) return {};
    try {
      await lspClientManager.ensureClient(projectId, language, projectPath, scope);
    } catch (err) {
      console.warn('[useLspConnection] ensureClient failed', err);
    }
  }
  return { closed: lspClientManager.whenClosed(projectId, language) };
}

async function keepConnected(target: Target, isCurrent: () => boolean, setReady: (ready: boolean) => void) {
  let connectedOnce = false;
  let failures = 0;
  while (isCurrent()) {
    const { closed } = await connect(target, isCurrent);
    if (!isCurrent()) return;
    if (closed) {
      connectedOnce = true;
      setReady(true);
      const since = Date.now();
      await closed;
      if (!isCurrent()) return;
      setReady(false);
      if (Date.now() - since >= STEADY_MS) failures = 0;
    }
    // A language whose server never started, such as one that isn't installed, isn't asked for again.
    if (!connectedOnce) return;
    await pause(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]!);
  }
}

type Params = {
  projectId: string | undefined;
  language: string | null;
  projectPath: string | undefined;
  chatId: string | undefined;
  draftFolder?: string;
};

/** Whether the language server is connected now. */
export function useLspConnection({ projectId, language, projectPath, chatId, draftFolder }: Params): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!projectId || !language || !projectPath) return;
    let current = true;
    const scope = folderScope(chatId, draftFolder);
    void keepConnected({ projectId, language, projectPath, scope }, () => current, setReady);
    return () => {
      current = false;
      // The next project or language never inherits this one's state.
      setReady(false);
    };
  }, [projectId, language, projectPath, chatId, draftFolder]);
  return ready;
}
