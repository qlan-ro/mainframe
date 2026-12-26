/**
 * The project workers this person has opened on this device, so their own
 * sessions there stay in the sidebar after they leave. Kept as names and ids,
 * never a ticket, and only while the project is still one of theirs.
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { useKnownCloud, type KnownCloud } from '../cloud/known';

const KEY = 'mf:known-workspaces';

export type KnownWorker = Pick<CloudWorker, 'id' | 'projectId' | 'workspaceId' | 'name'>;
type KnownWorkspace = KnownWorker & { membershipId: string };

const isKnown = (v: Partial<KnownWorkspace> | null): v is KnownWorkspace =>
  [v?.id, v?.projectId, v?.workspaceId, v?.name, v?.membershipId].every((field) => typeof field === 'string');

function read(): KnownWorkspace[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isKnown) : [];
  } catch {
    return [];
  }
}

const useWorkspaceStore = create<{ list: KnownWorkspace[] }>(() => ({ list: read() }));

/** Reads the saved list again: tests start each case from their own storage. */
export const reloadKnownWorkspaces = () => useWorkspaceStore.setState({ list: read() });

function write(list: KnownWorkspace[]) {
  useWorkspaceStore.setState({ list });
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: the list lasts until the app restarts */
  }
}

export const workspaceKey = ({ workspaceId }: Pick<CloudWorker, 'workspaceId'>) => 'workspace:' + workspaceId;

const usable = (list: KnownWorkspace[], known: KnownCloud | null) =>
  list.filter(({ projectId, membershipId }) =>
    known?.projects.some((p) => p.id === projectId && p.membershipId === membershipId),
  );

export function rememberWorkspace({ id, projectId, workspaceId, name }: KnownWorker) {
  const project = useKnownCloud.getState().known?.projects.find((p) => p.id === projectId);
  if (!project) return;
  const entry = { id, projectId, workspaceId, name, membershipId: project.membershipId };
  const others = useWorkspaceStore.getState().list.filter((w) => w.workspaceId !== workspaceId);
  write([...others, entry]);
}

export function forgetWorkspace(id: string) {
  write(useWorkspaceStore.getState().list.filter((w) => workspaceKey(w) !== id));
}

export function subscribeKnownWorkspaces(listener: () => void) {
  const cloud = useKnownCloud.subscribe(listener);
  const local = useWorkspaceStore.subscribe(listener);
  return () => {
    cloud();
    local();
  };
}

export const knownWorkspace = (id: string) =>
  usable(useWorkspaceStore.getState().list, useKnownCloud.getState().known).find((w) => workspaceKey(w) === id);

export const knownWorkspaces = (): KnownWorker[] =>
  usable(useWorkspaceStore.getState().list, useKnownCloud.getState().known);

export function useKnownWorkspaceIds(): string[] {
  const list = useWorkspaceStore((s) => s.list);
  const known = useKnownCloud((s) => s.known);
  return useMemo(() => usable(list, known).map(workspaceKey), [list, known]);
}
