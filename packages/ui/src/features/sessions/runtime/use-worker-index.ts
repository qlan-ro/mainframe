/** Fills the worker index: the active worker's own list, and a feed for each of the others. */
import { useEffect, useMemo } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { useStableList } from '@/lib/use-stable-list';
import { underOwnNames } from '@/store/project-names';
import { useProjectsStore } from '@/store/projects';
import { useUnreadStore } from '@/store/unread-store';
import { useCloudAccount } from '../../cloud/account';
import { remoteDaemonsLoaded, useRemoteDaemons } from '../../daemon/use-daemon-registry';
import { useDirectoryEntries } from '../../projects/bot-directory';
import { LOCAL_WORKER } from '../../projects/placement/placement-store';
import { useKnownWorkspaceIds } from '../../project-workers/known-workspaces';
import { endOpening, useOpening } from '../navigation-turn';
import { listedThreadItemsToSessionItems } from '../view-model/task-chats';
import { useSessionListLoadState } from './list-load-state';
import { useThreadItems } from './use-thread-items';
import { followWorker } from './worker-feed';
import { keepWorkers, recordWorker, useWorkerSessions, type WorkerBot } from './worker-sessions';

/** Every paired worker, this Mac first. The order never depends on which one is active. */
export function useWorkerIds(): string[] {
  const remotes = useRemoteDaemons();
  return useStableList(useMemo(() => [LOCAL_WORKER, ...remotes.map(({ id }) => id)], [remotes]));
}

/** Every worker with sessions of this person's: the paired ones, then the project workers opened on this device. */
export function useSessionWorkerIds(): string[] {
  const paired = useWorkerIds();
  const projects = useKnownWorkspaceIds();
  return useStableList(useMemo(() => [...paired, ...projects], [paired, projects]));
}

/** The active worker's own lists are in: until then its last known ones stand in. */
export function useOwnListReady(): boolean {
  const loaded = useSessionListLoadState((s) => s.loaded);
  const listed = useProjectsStore((s) => s.listed);
  const loading = useAuiState((s) => s.threads.isLoading);
  return loaded && listed && !loading;
}

/** Marks what turned unread while this worker was in the background. */
function useCarryUnread(workerId: string): void {
  useEffect(() => {
    for (const id of useWorkerSessions.getState().workers[workerId]?.unread ?? [])
      useUnreadStore.getState().markUnread(id);
  }, [workerId]);
}

function useRecordActive(workerId: string): void {
  const threads = useThreadItems();
  const projects = useProjectsStore((s) => s.projects);
  const directories = useDirectoryEntries();
  const unread = useUnreadStore((s) => s.unread);
  const ready = useOwnListReady();
  const connected = useIsConnected();
  useEffect(() => {
    if (!ready || !connected) return;
    const items = listedThreadItemsToSessionItems(threads).flatMap(({ remoteId, ...item }) =>
      remoteId ? [{ ...item, id: remoteId, remoteId }] : [],
    );
    const loaded = projects.every(({ id }) => directories.get(id)?.data);
    const bots: Record<string, WorkerBot> = loaded ? {} : { ...useWorkerSessions.getState().workers[workerId]?.bots };
    for (const { data } of directories.values())
      for (const { chatId, removedAt, name, coordinator } of data?.bots ?? [])
        if (chatId && !removedAt) bots[chatId] = { name, coordinator };
    recordWorker(workerId, { items, projects: underOwnNames(projects), bots, unread: [...unread] });
  }, [ready, connected, workerId, threads, projects, directories, unread]);
}

/** A session picked on another worker has arrived once it is the open one. */
function useSettleOpening(workerId: string): void {
  const open = useAuiState((s) => s.threadListItem?.remoteId);
  const session = useOpening((s) => s.session);
  useEffect(() => {
    if (session?.workerId === workerId && session.chatId === open) endOpening();
  }, [session, workerId, open]);
}

/** The others that can be asked: a project worker only once Cloud can give out a ticket for it. */
function useFollowedIds(active: string, workers: string[]): string[] {
  const signedIn = useCloudAccount((s) => s.account != null);
  return useStableList(
    useMemo(() => workers.filter((id) => id !== active && (signedIn || !isWorkspace(id))), [workers, active, signedIn]),
  );
}

export function useWorkerIndex(): void {
  const active = getActiveDaemon().id;
  const workers = useSessionWorkerIds();
  const followed = useFollowedIds(active, workers);
  const painted = useAfterFirstPaint();
  useCarryUnread(active);
  useRecordActive(active);
  useSettleOpening(active);
  useEffect(() => {
    if (painted && remoteDaemonsLoaded()) keepWorkers(new Set(workers));
  }, [workers, painted]);
  useEffect(() => {
    if (!painted) return;
    const stops = followed.map(followWorker);
    return () => stops.forEach((stop) => stop());
  }, [followed, painted]);
}
