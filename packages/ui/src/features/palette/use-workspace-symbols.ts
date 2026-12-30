import { useEffect, useRef, useState } from 'react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { lspClientManager, initLspPort, getLspLanguage, type LspSymbol } from '@/lib/lsp';
import { useLayoutStore } from '@/store/layout';
import { activeFileTab } from '@/store/run-pane-file-tabs';
import { placeKey } from '@/lib/place-key';
import { useDebounce } from '@/features/files/use-search-answer';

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
  draftFolder: string | undefined;
  term: string;
  enabled: boolean;
}

interface Answer {
  /** Where these symbols are. */
  place: string | null;
  /** The term these symbols are for. */
  term: string | null;
  symbols: LspSymbol[];
  failed: boolean;
}
const NO_ANSWER: Answer = { place: null, term: null, symbols: [], failed: false };

export function useWorkspaceSymbols({ port, projectId, projectPath, chatId, draftFolder, term, enabled }: Args): {
  symbols: LspSymbol[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
} {
  const debounced = useDebounce(term, 250);
  const place = placeKey(port, projectId, chatId, draftFolder);
  const [latest, setAnswer] = useState<Answer>(NO_ANSWER);
  const [again, setAgain] = useState(0);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const reqId = ++reqIdRef.current;
    if (!enabled || !projectId || debounced.trim().length < 1) {
      setAnswer(NO_ANSWER);
      return;
    }
    const language = pickSymbolLanguage();
    const release = lspClientManager.holdFolder(projectId, language, draftFolder);
    void (async () => {
      try {
        await initLspPort();
        if (reqId !== reqIdRef.current) return;
        if (!lspClientManager.hasClient(projectId, language, draftFolder)) {
          const scope = folderScope(chatId, draftFolder);
          await lspClientManager.ensureClient(projectId, language, projectPath ?? '', scope);
        }
        const symbols = await lspClientManager.getWorkspaceSymbols(projectId, language, debounced.trim(), draftFolder);
        if (reqId === reqIdRef.current) setAnswer({ place, term: debounced, symbols, failed: false });
      } catch (err) {
        console.warn('[use-workspace-symbols] query failed', err);
        if (reqId === reqIdRef.current) setAnswer({ place, term: debounced, symbols: [], failed: true });
      }
    })();
    return () => {
      reqIdRef.current++;
      release();
    };
  }, [place, enabled, port, projectId, projectPath, chatId, draftFolder, debounced, again]);

  const answer = latest.place === place ? latest : NO_ANSWER;
  const wanted = enabled && Boolean(projectId) && term.trim().length > 0;
  return {
    symbols: answer.symbols,
    failed: answer.failed,
    loading: wanted && answer.term !== term,
    retry: () => setAgain((count) => count + 1),
  };
}
