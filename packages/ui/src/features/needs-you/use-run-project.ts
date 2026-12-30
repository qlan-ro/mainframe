import { useEffect } from 'react';
import { findDefinitionInCache, findRunInCache } from '../automations/data/library-cache';
import { useAutomationsStore } from '../automations/data/use-automations-store';
import type { NeedsYouItem } from './needs-you';

/** An automation's question names its run only, so the run's project comes from the library. */
export function useRunProject(items: readonly NeedsYouItem[]) {
  const libraries = useAutomationsStore((s) => s.libraries);
  const loadLibrary = useAutomationsStore((s) => s.loadLibrary);
  const unknown = items.some((i) => i.kind === 'automation') && !libraries.all;
  useEffect(() => {
    if (unknown) void loadLibrary(null);
  }, [unknown, loadLibrary]);
  return (runId: string) => {
    const run = findRunInCache(libraries, runId);
    return (run && findDefinitionInCache(libraries, run.automationId)?.projectId) ?? undefined;
  };
}
