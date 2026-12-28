import { create } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useArtifactLabels } from '@/features/artifact-library/tab-context';
import { useActiveBasesStore } from './active-bases-store';
import { isFileTab } from './run-pane-file-tabs';
import type { RunTab } from './run-pane';

const keyFor = (session: string | null, scope: string | null) => JSON.stringify([getActiveDaemon().id, session, scope]);
const useClosed = create<Map<string, RunTab>>(() => new Map());

const canReopen = (tab: RunTab) =>
  isFileTab(tab) || tab.artifact || (tab.kind === 'chat' && tab.role !== 'side') || (tab.kind === 'url' && tab.url);

/** The tab, with the name on screen: an artifact's comes from its open page. */
function named(tab: RunTab): RunTab {
  const label = tab.artifact && useArtifactLabels.getState().get(tab.artifact);
  return label ? { ...tab, title: label.title } : tab;
}

export function rememberClosed(session: string | null, tab: RunTab) {
  if (!session || !canReopen(tab)) return;
  const scope = useActiveBasesStore.getState().scopeKey;
  if (tab.kind !== 'chat' && (tab.scopeKey ?? null) !== scope) return;
  const key = keyFor(session, scope);
  const entries = new Map(useClosed.getState());
  entries.delete(key);
  entries.set(key, named(tab));
  if (entries.size > 30) entries.delete(entries.keys().next().value!);
  useClosed.setState(entries, true);
}

export function useLastClosed(session: string | null) {
  const scope = useActiveBasesStore((s) => s.scopeKey);
  const key = keyFor(session, scope);
  const tab = useClosed((entries) => entries.get(key));
  const clear = () => {
    const entries = new Map(useClosed.getState());
    if (entries.get(key) !== tab) return;
    entries.delete(key);
    useClosed.setState(entries, true);
  };
  return { tab, clear };
}
