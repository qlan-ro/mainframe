/**
 * useLspDocument — LSP lifecycle hook for EditorTab.
 *
 * Encapsulates:
 *  - the connection to the language server (`use-lsp-connection`)
 *  - ensure-document-open effect
 *  - extraExtensions useMemo (CM6 LSP extensions)
 */
import { useEffect, useMemo } from 'react';
import { lspClientManager, getLspLanguage, type LspProviders } from '@/lib/lsp';
import { createLspExtensions } from './lsp/cm-lsp-extensions';
import { useLspConnection } from './use-lsp-connection';

interface UseLspDocumentParams {
  path: string;
  projectId: string | undefined;
  projectPath: string | undefined;
  chatId: string | undefined;
  draftFolder: string | undefined;
  loadedValue: string | null;
}

interface UseLspDocumentResult {
  lspReady: boolean;
  providers: LspProviders;
  extraExtensions: ReturnType<typeof createLspExtensions> | undefined;
}

export function useLspDocument({
  path,
  projectId,
  projectPath,
  chatId,
  draftFolder,
  loadedValue,
}: UseLspDocumentParams): UseLspDocumentResult {
  // Derive the LSP language from the file path. Null when not supported.
  const lspLanguage = projectId ? getLspLanguage(path) : null;
  const lspReady = useLspConnection({ projectId, language: lspLanguage, projectPath, chatId, draftFolder });

  // Open the document on the LSP server once the client is ready. Hover /
  // go-to-def return empty results until the server has seen a didOpen with
  // the file content. ensureDocumentOpen dedups per URI, so re-runs are no-ops.
  useEffect(() => {
    if (!lspReady || !projectId || !lspLanguage || loadedValue == null) return;
    const doc = { filePath: path, languageId: lspLanguage, version: 1, text: loadedValue };
    lspClientManager.ensureDocumentOpen(projectId, lspLanguage, doc, draftFolder);
  }, [lspReady, projectId, lspLanguage, path, loadedValue, draftFolder]);

  const providers = useMemo<LspProviders>(
    () => (draftFolder ? lspClientManager.inFolder(draftFolder) : lspClientManager),
    [draftFolder],
  );

  // Build LSP CM6 extensions when a project + supported language is present.
  const extraExtensions = useMemo(() => {
    if (!projectId || !lspLanguage) return undefined;
    return createLspExtensions(providers, {
      projectId,
      language: lspLanguage,
      filePath: path,
      lspReady,
    });
  }, [projectId, lspLanguage, path, lspReady, providers]);

  return { lspReady, providers, extraExtensions };
}
