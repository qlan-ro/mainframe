import { create } from 'zustand';
import type { LaunchOutputEntry } from '@qlan-ro/mainframe-client-core/api/launch';
import { gainedSince, joinOutput, outputEntry, type LogEntry } from './launch-log';

export type { LogEntry };
export const MAX_LOG_CHUNKS = 501;

/** The folder a config runs in. A worktree's servers are not the project folder's, whatever their names. */
export function launchScope(projectId: string, effectivePath: string): string {
  return `${projectId}:${effectivePath}`;
}

/** Composite key: `${scope}:${name}` */
export function launchKey(scope: string, name: string): string {
  return `${scope}:${name}`;
}

export function isLive(status: string): boolean {
  return status === 'running' || status === 'starting';
}

function without<V>(map: Map<string, V>, k: string): Map<string, V> {
  const next = new Map(map);
  next.delete(k);
  return next;
}

interface SandboxState {
  logs: Map<string, LogEntry[]>;
  /** The logs when the connection was last lost. What came after them came live. */
  earlier: Map<string, LogEntry[]>;
  /** Launches whose log misses nothing of their run. */
  complete: ReadonlySet<string>;
  processStatuses: Map<string, string>;
  tunnelUrls: Map<string, string>;
  /** Why a running config has no tunnel to preview it through. */
  tunnelErrors: Map<string, string>;
  consoleVisible: boolean;
  appendLog: (scope: string, name: string, entry: LogEntry) => void;
  setProcessStatus: (scope: string, name: string, status: string) => void;
  /** What the daemon lists is all that runs in the scope. `before` holds the statuses when it was asked. */
  setProcessStatuses: (scope: string, statuses: Record<string, string>, before?: Map<string, string>) => void;
  setTunnelUrl: (scope: string, name: string, url: string) => void;
  setTunnelError: (scope: string, name: string, error: string) => void;
  setTunnelUrls: (scope: string, urls: Record<string, string>) => void;
  /** Drops the address and any error with it, so the next run starts clean. */
  clearTunnelUrl: (scope: string, name: string) => void;
  /** A new run's log starts empty, and from here on it misses nothing. */
  beginRun: (scope: string, name: string) => void;
  /** What launches print from now on goes unheard. */
  connectionLost: () => void;
  /**
   * Puts what the worker kept in front of what came live. `asked` is the state when it was asked. False while the two
   * can't be joined for sure. With `settle` the likeliest join is taken.
   */
  adoptOutput: (
    scope: string,
    kept: Record<string, LaunchOutputEntry[]>,
    asked: Pick<SandboxState, 'logs' | 'earlier'>,
    settle: boolean,
  ) => boolean;
  toggleConsole: () => void;
  setConsoleVisible: (visible: boolean) => void;
}

export const useSandboxStore = create<SandboxState>((set, get) => ({
  logs: new Map(),
  earlier: new Map(),
  complete: new Set(),
  processStatuses: new Map(),
  tunnelUrls: new Map(),
  tunnelErrors: new Map(),
  consoleVisible: false,

  appendLog: (scope, name, entry) =>
    set((s) => {
      const k = launchKey(scope, name);
      const logs = new Map(s.logs);
      const current = logs.get(k) ?? [];
      logs.set(k, [...current.slice(1 - MAX_LOG_CHUNKS), entry]);
      return { logs };
    }),

  setProcessStatus: (scope, name, status) =>
    set((s) => ({ processStatuses: new Map(s.processStatuses).set(launchKey(scope, name), status) })),

  setProcessStatuses: (scope, statuses, before) =>
    set((s) => {
      const asked = before ?? s.processStatuses;
      const processStatuses = new Map(s.processStatuses);
      const tunnelUrls = new Map(s.tunnelUrls);
      const tunnelErrors = new Map(s.tunnelErrors);
      for (const name of new Set([...filterByScope(asked, scope).keys(), ...Object.keys(statuses)])) {
        const k = launchKey(scope, name);
        // An event that came since the daemon was asked is newer than its answer.
        if (s.processStatuses.get(k) !== asked.get(k)) continue;
        const status = statuses[name] ?? 'stopped';
        processStatuses.set(k, status);
        if (isLive(status)) continue;
        tunnelUrls.delete(k);
        tunnelErrors.delete(k);
      }
      return { processStatuses, tunnelUrls, tunnelErrors };
    }),

  setTunnelUrl: (scope, name, url) =>
    set((state) => {
      const next = new Map(state.tunnelUrls);
      next.set(launchKey(scope, name), url);
      return { tunnelUrls: next, tunnelErrors: without(state.tunnelErrors, launchKey(scope, name)) };
    }),

  setTunnelError: (scope, name, error) =>
    set((state) => ({
      tunnelUrls: without(state.tunnelUrls, launchKey(scope, name)),
      tunnelErrors: new Map(state.tunnelErrors).set(launchKey(scope, name), error),
    })),

  setTunnelUrls: (scope, urls) =>
    set((state) => {
      const next = new Map(state.tunnelUrls);
      for (const [name, url] of Object.entries(urls)) {
        next.set(launchKey(scope, name), url);
      }
      return { tunnelUrls: next };
    }),

  clearTunnelUrl: (scope, name) =>
    set((state) => ({
      tunnelUrls: without(state.tunnelUrls, launchKey(scope, name)),
      tunnelErrors: without(state.tunnelErrors, launchKey(scope, name)),
    })),

  beginRun: (scope, name) =>
    set((s) => {
      const k = launchKey(scope, name);
      return { logs: without(s.logs, k), complete: new Set(s.complete).add(k) };
    }),

  connectionLost: () => set((s) => ({ earlier: s.logs, complete: new Set() })),

  adoptOutput: (scope, kept, asked, settle) => {
    const s = get();
    if (s.earlier !== asked.earlier) return false;
    const logs = new Map(s.logs);
    const complete = new Set(s.complete);
    let joinedAll = true;
    for (const [name, entries] of Object.entries(kept)) {
      const k = launchKey(scope, name);
      if (complete.has(k)) continue;
      const log = s.logs.get(k) ?? [];
      const live = gainedSince(s.earlier.get(k) ?? [], log);
      const known = live.length - gainedSince(asked.logs.get(k) ?? [], log).length;
      const joined = joinOutput(entries.map(outputEntry), live, known, settle);
      if (!joined) {
        joinedAll = false;
        continue;
      }
      logs.set(k, joined);
      complete.add(k);
    }
    set({ logs, complete });
    return joinedAll;
  },

  toggleConsole: () => set((s) => ({ consoleVisible: !s.consoleVisible })),
  setConsoleVisible: (visible) => set({ consoleVisible: visible }),
}));

/** Filter store maps to entries of one scope, by config name. */
export function filterByScope<V>(map: Map<string, V>, scope: string): Map<string, V> {
  const prefix = `${scope}:`;
  const result = new Map<string, V>();
  for (const [k, v] of map) {
    if (k.startsWith(prefix)) result.set(k.slice(prefix.length), v);
  }
  return result;
}
