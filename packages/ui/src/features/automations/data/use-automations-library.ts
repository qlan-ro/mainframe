/**
 * useAutomationsLibrary — subscribe one surface to one scope's library entry,
 * loading it on mount and whenever the scope changes. Null is every project.
 */
import { useEffect } from 'react';
import { scopeKeyOf, type LibraryEntry } from './library-cache';
import { selectLibrary, useAutomationsStore } from './use-automations-store';

export function useAutomationsLibrary(projectId: string | null, enabled = true): LibraryEntry {
  const loadLibrary = useAutomationsStore((s) => s.loadLibrary);
  useEffect(() => {
    if (enabled) void loadLibrary(projectId);
  }, [enabled, projectId, loadLibrary]);
  return useAutomationsStore(selectLibrary(scopeKeyOf(projectId)));
}

/** Loads the open view's entry again, for a Retry. */
export function useReloadLibrary(): () => Promise<void> {
  const loadLibrary = useAutomationsStore((s) => s.loadLibrary);
  const scopeProjectId = useAutomationsStore((s) => s.scopeProjectId);
  return () => loadLibrary(scopeProjectId);
}
