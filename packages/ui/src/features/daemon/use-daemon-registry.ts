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
import { daemonOrigin, parseRemoteUrl } from './pair-daemon';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveDaemon } from './active-daemon-context';
import { daemonReadsPaused, invalidateDaemonReads, withDaemonReadsPaused } from './daemon-read-invalidation';

export interface UseDaemonRegistryResult {
  daemons: DaemonMeta[];
  activeId: string;
  reload(): Promise<void>;
  add(meta: DaemonMeta, token: string): Promise<void>;
  rename(id: string, label: string): Promise<void>;
  remove(id: string): Promise<void>;
  switchTo(id: string): Promise<void>;
  retoken(id: string): Promise<void>;
}

function buildSyntheticLocal(port: number): DaemonMeta {
  return { id: 'local', kind: 'local', label: 'This Mac', host: `127.0.0.1:${port}` };
}

function buildLocalTarget(port: number): DaemonTarget {
  return { id: 'local', kind: 'local', label: 'This Mac', baseUrl: `http://127.0.0.1:${port}`, token: null };
}

async function buildRemoteTarget(meta: DaemonMeta): Promise<DaemonTarget> {
  const token = await getHost().daemons.getToken(meta.id);
  const { baseUrl } = parseRemoteUrl(daemonOrigin(meta));
  return { id: meta.id, kind: 'remote', label: meta.label, baseUrl, token };
}

export async function resolveDaemonReadTarget(id: string, localHost: string): Promise<DaemonTarget | null> {
  if (daemonReadsPaused(id)) throw new Error('Environment is being updated');
  if (id === 'local') return buildLocalTarget(Number(new URL(`http://${localHost}`).port || 80));
  const meta = remotesSnapshot.find((entry) => entry.id === id);
  if (!meta) return null;
  const target = await buildRemoteTarget(meta);
  return target.token ? target : null;
}

// The remote list is shared across ALL useDaemonRegistry consumers (mirrors the
// active-daemon singleton pattern) so a mutation in one surface — e.g. add() in
// the Add-remote dialog — is reflected everywhere — e.g. the footer picker —
// immediately, without waiting for a reload/remount. Per-component useState made
// each call site independent, so a paired daemon stayed invisible until reload.
let remotesSnapshot: DaemonMeta[] = [];
let remotesRequest = 0;
const remotesListeners = new Set<() => void>();
function subscribeRemotes(cb: () => void): () => void {
  remotesListeners.add(cb);
  return () => {
    remotesListeners.delete(cb);
  };
}
async function loadRemotes(): Promise<void> {
  const request = ++remotesRequest;
  try {
    const remotes = await getHost().daemons.list();
    if (request !== remotesRequest) return;
    remotesSnapshot = remotes;
    remotesListeners.forEach((l) => l());
  } catch (e: unknown) {
    console.warn('[useDaemonRegistry] daemons.list failed', e);
  }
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

export function useDaemonRegistry(): UseDaemonRegistryResult {
  const port = useDaemonPort();
  const { target, switchTo: contextSwitchTo } = useActiveDaemon();
  const remotes = useSyncExternalStore(subscribeRemotes, () => remotesSnapshot);

  const reload = useCallback((): Promise<void> => loadRemotes(), []);

  useEffect(() => {
    void loadRemotes();
  }, [port]);

  useEffect(() => {
    if (target.kind === 'local') cachedLocalPort = port;
  }, [target.kind, port]);

  const localPort = cachedLocalPort ?? port;

  const daemons = useMemo<DaemonMeta[]>(() => [buildSyntheticLocal(localPort), ...remotes], [localPort, remotes]);

  const add = useCallback(
    async (meta: DaemonMeta, token: string): Promise<void> => {
      await getHost().daemons.upsert(meta);
      await getHost().daemons.setToken(meta.id, token);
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

  const remove = useCallback(
    async (id: string): Promise<void> => {
      await withDaemonReadsPaused(id, async () => {
        await getHost().daemons.remove(id);
        if (target.id === id) {
          await contextSwitchTo(buildLocalTarget(localPort));
        }
        await reload();
      });
    },
    [target.id, localPort, contextSwitchTo, reload],
  );

  const switchTo = useCallback(
    async (id: string): Promise<void> => {
      let resolved: DaemonTarget;
      if (id === 'local') {
        resolved = buildLocalTarget(localPort);
      } else {
        // Read the live module-level snapshot, NOT the `remotes` value closed
        // over by this callback. A caller (e.g. AddRemoteDialog.handleConfirm)
        // may hold a `switchTo` reference from a render that predates a
        // just-finished `add()` — that callback's own remotes closure would
        // never see the daemon add() just persisted. remotesSnapshot is
        // updated synchronously by loadRemotes() before add()'s awaited
        // reload() resolves, so it is always current at call time.
        const meta = remotesSnapshot.find((m) => m.id === id);
        if (meta == null) {
          console.warn('[useDaemonRegistry] switchTo: unknown id', id);
          return;
        }
        resolved = await buildRemoteTarget(meta);
      }
      await contextSwitchTo(resolved);
    },
    [localPort, contextSwitchTo],
  );

  const retoken = useCallback(async (id: string): Promise<void> => {
    invalidateDaemonReads(id);
    const token = await getHost().daemons.getToken(id);
    if (token == null) {
      console.warn('[useDaemonRegistry] retoken: no stored token for', id);
      return;
    }
    updateActiveDaemonToken(id, token);
    clearAuthFailure(id);
  }, []);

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
