import { create } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveBasesStore } from './active-bases-store';
import { isFileTab } from './run-pane-file-tabs';
import type { RunTab } from './run-pane';

const keyFor = (session: string | null, scope: string | null) => JSON.stringify([getActiveDaemon().id, session, scope]);
const useClosed = create<Map<string, RunTab>>(() => new Map());

export function rememberClosed(session: string | null, tab: RunTab) {
  if (!session || tab.role === 'side' || !(isFileTab(tab) || tab.kind === 'chat' || (tab.kind === 'url' && tab.url)))
    return;
  const scope = useActiveBasesStore.getState().scopeKey;
  if (tab.kind !== 'chat' && (tab.scopeKey ?? null) !== scope) return;
  const key = keyFor(session, scope);
  const entries = new Map(useClosed.getState());
  entries.delete(key);
  entries.set(key, tab);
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
