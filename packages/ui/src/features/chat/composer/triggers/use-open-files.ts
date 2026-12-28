import { useMemo } from 'react';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useLayoutStore } from '@/store/layout';
import { filterRunByScope } from '@/store/run-scope-filter';
import { isFileTab } from '@/store/run-pane-file-tabs';

export function useOpenFiles(projectId: string | null, chatId: string | null, folder?: string) {
  const { tree, scopeKey } = useActiveBasesStore();
  const run = useLayoutStore((s) => s.run);
  return useMemo(() => {
    if (!scopeKey || !tree || tree.projectId !== projectId || (tree.chatId ?? null) !== chatId) return [];
    if (!chatId && tree.draftFolder !== folder) return [];
    const panes = filterRunByScope(run, scopeKey)?.panes ?? [];
    return panes.flatMap(({ tabs }) => tabs.flatMap((tab) => (isFileTab(tab) && tab.path ? [tab.path] : [])));
  }, [run, tree, scopeKey, projectId, chatId, folder]);
}
