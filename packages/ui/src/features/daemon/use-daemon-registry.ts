import { buildLocalTarget, buildSyntheticLocal } from '@/lib/daemon/local-target';
/**
 * useDaemonRegistry — lists all known daemons (local synthetic + persisted
 * remotes) and provides mutations: add, rename, remove, switchTo, retoken.
 *
 * The synthetic "local" entry is never persisted; it is always prepended to the
 * list derived from getHost().daemons.list().  Mutations reload the remote list
 * so callers always see consistent state.
 *
 * Pattern mirrors useProjects (useState + effect keyed by port, reload on demand).
 */
import { useEffect, useCallback, useMemo, useSyncExternalStore } from 'react';
import type { DaemonMeta, DaemonTarget } from '@qlan-ro/mainframe-types';
import { getHost } from '@/lib/host';
import { updateActiveDaemonToken } from '@/lib/daemon/active-daemon';
import { clearAuthFailure } from '@/lib/daemon/auth-failure-store';
import { disconnectPersonalWorker, isPersonalSsh, personalWorkerUrl } from './personal-worker';
import { daemonOrigin, parseRemoteUrl } from './pair-daemon';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { closeTerminalsOf } from '@/store/worker-terminals';
import { useActiveDaemon } from './active-daemon-context';
import type { SwitchOptions } from './switch-options';

export interface UseDaemonRegistryResult {
  daemons: DaemonMeta[];
  activeId: string;
  reload(): Promise<void>;
  add(meta: DaemonMeta, token: string): Promise<void>;
  rename(id: string, label: string): Promise<void>;
  remove(id: string): Promise<void>;
  switchTo(id: string, options?: SwitchOptions): Promise<void>;
  retoken(id: string): Promise<void>;
}

async function buildRemoteTarget(meta: DaemonMeta): Promise<DaemonTarget> {
  const token = await getHost().daemons.getToken(meta.id);
  if (isPersonalSsh(meta.id) && !token) throw new Error('Pair this worker again to use it.');
  const baseUrl = isPersonalSsh(meta.id)
    ? await personalWorkerUrl(meta.id)
    : parseRemoteUrl(daemonOrigin(meta)).baseUrl;
  return { id: meta.id, kind: 'remote', label: meta.label, baseUrl, token };
}

// The remote list is shared across ALL useDaemonRegistry consumers (mirrors the
// active-daemon singleton pattern) so a mutation in one surface — e.g. add() in
// the Add-remote dialog — is reflected everywhere — e.g. the footer picker —
// immediately, without waiting for a reload/remount. Per-component useState made
// each call site independent, so a paired daemon stayed invisible until reload.
let remotesSnapshot: DaemonMeta[] = [];
let remotesLoaded = false;
const remotesListeners = new Set<() => void>();
export function subscribeRemotes(cb: () => void): () => void {
  remotesListeners.add(cb);
  return () => {
    remotesListeners.delete(cb);
  };
}
/** Loads the paired remotes again, for code that saved one outside the hook. */
export async function reloadRemoteDaemons(): Promise<void> {
  try {
    remotesSnapshot = await getHost().daemons.list();
    remotesLoaded = true;
    remotesListeners.forEach((l) => l());
  } catch (e: unknown) {
    console.warn('[useDaemonRegistry] daemons.list failed', e);
  }
}

/** The paired remotes alone, for a surface that may render outside the active-daemon provider. */
export function useRemoteDaemons(): DaemonMeta[] {
  useEffect(() => {
    void reloadRemoteDaemons();
  }, []);
  return useSyncExternalStore(subscribeRemotes, () => remotesSnapshot);
}

/** The paired remotes as last loaded, read outside React. */
export function peekRemoteDaemons(): DaemonMeta[] {
  return remotesSnapshot;
}

/** False until the first load: an empty list then says nothing about what is paired. */
export function remoteDaemonsLoaded(): boolean {
  return remotesLoaded;
}

// `useDaemonPort()` tracks the CURRENTLY ACTIVE daemon's port (App.tsx's
// `DaemonGatedShell` derives it from `target.baseUrl`), not a fixed "local
// sidecar" port — it equals the remote's port whenever a remote is active.
// Cache the true local port here the moment we observe it (the active target
// really is local), so switchTo('local')/remove()'s local fallback can
// restore the real sidecar port even after `port` has since been overwritten
// by a remote switch. Without this, switching to a remote and back corrupts
// the synthetic "local" entry's host/baseUrl permanently (127.0.0.1:<remote's
// port>), because `buildLocalTarget` had nothing else to read from.
let cachedLocalPort: number | null = null;

/**
 * How to reach `id` through its stored pairing, without switching to it.
 * Reads the live remote snapshot, not a render's closure: a caller may hold a
 * callback from before an `add()` that just persisted the daemon.
 */
export async function daemonTarget(id: string, localPort = cachedLocalPort): Promise<DaemonTarget | undefined> {
  if (id === 'local') return localPort == null ? undefined : buildLocalTarget(localPort);
  const meta = remotesSnapshot.find((m) => m.id === id);
  return meta && buildRemoteTarget(meta);
}

function useEditWorkers(remotes: DaemonMeta[], reload: typeof reloadRemoteDaemons) {
  const add = useCallback(
    async (meta: DaemonMeta, token: string): Promise<void> => {
      await getHost().daemons.setToken(meta.id, token);
      await getHost().daemons.upsert(meta);
      await reload();
    },
    [reload],
  );

  const rename = useCallback(
    async (id: string, label: string): Promise<void> => {
      const existing = remotes.find((m) => m.id === id);
      if (existing == null) {
        console.warn('[useDaemonRegistry] rename: unknown id', id);
        return;
      }
      await getHost().daemons.upsert({ ...existing, label });
      await reload();
    },
    [remotes, reload],
  );

  return { add, rename };
}

function useWorkerActions(
  localPort: number,
  activeId: string,
  contextSwitchTo: ReturnType<typeof useActiveDaemon>['switchTo'],
  reload: typeof reloadRemoteDaemons,
) {
  const remove = useCallback(
    async (id: string): Promise<void> => {
      if (isPersonalSsh(id)) await disconnectPersonalWorker(id);
      await getHost().daemons.remove(id);
      if (activeId === id) {
        await contextSwitchTo(buildLocalTarget(localPort), { carry: 'written' });
      }
      const gone = (workerId: string) => workerId === id;
      forgetWorkers(gone);
      closeTerminalsOf(gone);
      await reload();
    },
    [activeId, localPort, contextSwitchTo, reload],
  );

  const switchTo = useCallback(
    async (id: string, options?: SwitchOptions): Promise<void> => {
      const resolved = await daemonTarget(id, localPort);
      if (resolved == null) {
        console.warn('[useDaemonRegistry] switchTo: unknown id', id);
        return;
      }
      await contextSwitchTo(resolved, options);
    },
    [localPort, contextSwitchTo],
  );

  const retoken = useCallback(async (id: string): Promise<void> => {
    const token = await getHost().daemons.getToken(id);
    if (token == null) {
      console.warn('[useDaemonRegistry] retoken: no stored token for', id);
      return;
    }
    updateActiveDaemonToken(id, token);
    clearAuthFailure(id);
  }, []);

  return { remove, switchTo, retoken };
}

export function useDaemonRegistry(): UseDaemonRegistryResult {
  const port = useDaemonPort();
  const { target, switchTo: contextSwitchTo } = useActiveDaemon();
  const remotes = useSyncExternalStore(subscribeRemotes, () => remotesSnapshot);

  const reload = useCallback((): Promise<void> => reloadRemoteDaemons(), []);

  useEffect(() => {
    void reloadRemoteDaemons();
  }, [port]);

  useEffect(() => {
    if (target.kind === 'local') cachedLocalPort = port;
  }, [target.kind, port]);

  const localPort = cachedLocalPort ?? port;

  const daemons = useMemo<DaemonMeta[]>(() => [buildSyntheticLocal(localPort), ...remotes], [localPort, remotes]);

  const { add, rename } = useEditWorkers(remotes, reload);
  const { remove, switchTo, retoken } = useWorkerActions(localPort, target.id, contextSwitchTo, reload);
  return {
    daemons,
    activeId: target.id,
    reload,
    add,
    rename,
    remove,
    switchTo,
    retoken,
  };
}
