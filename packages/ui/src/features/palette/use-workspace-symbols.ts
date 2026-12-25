import { useEffect, useRef, useState } from 'react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { lspClientManager, initLspPort, getLspLanguage, type LspSymbol } from '@/lib/lsp';
import { useLayoutStore } from '@/store/layout';
import { activeFileTab } from '@/store/run-pane-file-tabs';
import { useDebounce } from '@/features/files/use-file-search';

/** The active editor tab's LSP language, else 'typescript' (v1 default). */
export function pickSymbolLanguage(): string {
  const active = activeFileTab(useLayoutStore.getState().run);
  return (active?.path ? getLspLanguage(active.path) : null) ?? 'typescript';
}

interface Args {
  port: number;
  projectId?: string;
  projectPath?: string;
  chatId?: string;
  draftFolder?: string;
  term: string;
  enabled: boolean;
}

interface Answer {
  /** The term these symbols are for. */
  term: string | null;
  symbols: LspSymbol[];
  failed: boolean;
}
const NO_ANSWER: Answer = { term: null, symbols: [], failed: false };

export function useWorkspaceSymbols({ port, projectId, projectPath, chatId, draftFolder, term, enabled }: Args): {
  symbols: LspSymbol[];
  loading: boolean;
  failed: boolean;
} {
  const debounced = useDebounce(term, 250);
  const [answer, setAnswer] = useState<Answer>(NO_ANSWER);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const reqId = ++reqIdRef.current;
    if (!enabled || !projectId || debounced.trim().length < 1) {
      setAnswer(NO_ANSWER);
      return;
    }
    const language = pickSymbolLanguage();
    void (async () => {
      try {
        await initLspPort();
        if (!lspClientManager.hasClient(projectId, language)) {
          const scope = folderScope(chatId, draftFolder);
          await lspClientManager.ensureClient(projectId, language, projectPath ?? '', scope);
        }
        const symbols = await lspClientManager.getWorkspaceSymbols(projectId, language, debounced.trim());
        if (reqId === reqIdRef.current) setAnswer({ term: debounced, symbols, failed: false });
      } catch (err) {
        console.warn('[use-workspace-symbols] query failed', err);
        if (reqId === reqIdRef.current) setAnswer({ term: debounced, symbols: [], failed: true });
      }
    })();
  }, [enabled, port, projectId, projectPath, chatId, draftFolder, debounced]);

  const wanted = enabled && Boolean(projectId) && term.trim().length > 0;
  return { symbols: answer.symbols, failed: answer.failed, loading: wanted && answer.term !== term };
}
