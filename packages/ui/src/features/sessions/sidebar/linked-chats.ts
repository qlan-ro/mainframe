/**
 * Chats the sidebar lists beside the active worker's own sessions. Each source
 * publishes its rows per project under its own key and takes them back when it
 * unmounts: shared bots, the person's other workers, and teammates' sessions.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import type { LinkedTreeRow } from '../../projects/project-tree';

interface Published {
  projectId: string;
  rows: readonly LinkedTreeRow[];
}

export const useLinkedChats = create<{ sources: Readonly<Record<string, Published>> }>(() => ({ sources: {} }));

export function usePublishLinkedChats(source: string, projectId: string, rows: readonly LinkedTreeRow[]): void {
  useEffect(() => {
    if (rows.length === 0) return;
    useLinkedChats.setState((s) => ({ sources: { ...s.sources, [source]: { projectId, rows } } }));
    return () =>
      useLinkedChats.setState((s) => ({
        sources: Object.fromEntries(Object.entries(s.sources).filter(([key]) => key !== source)),
      }));
  }, [source, projectId, rows]);
}

export function linkedByProject(sources: Readonly<Record<string, Published>>): Map<string, LinkedTreeRow[]> {
  const out = new Map<string, LinkedTreeRow[]>();
  for (const { projectId, rows } of Object.values(sources))
    out.set(projectId, [...(out.get(projectId) ?? []), ...rows]);
  return out;
}
