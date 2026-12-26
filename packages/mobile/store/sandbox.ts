import { create } from 'zustand';

export const MAX_LOG_CHUNKS = 501;

export interface LogEntry {
  timestamp: number;
  level: 'info' | 'warn' | 'error';
  text: string;
}

/** The folder a config runs in. A worktree's servers are not the project folder's, whatever their names. */
export function launchScope(projectId: string, effectivePath: string): string {
  return `${projectId}:${effectivePath}`;
}

/** Composite key: `${scope}:${name}` */
function key(scope: string, name: string): string {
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
  clearLogs: (scope: string, name: string) => void;
  toggleConsole: () => void;
  setConsoleVisible: (visible: boolean) => void;
}

export const useSandboxStore = create<SandboxState>((set) => ({
  logs: new Map(),
  processStatuses: new Map(),
  tunnelUrls: new Map(),
  tunnelErrors: new Map(),
  consoleVisible: false,

  appendLog: (scope, name, entry) =>
    set((s) => {
      const k = key(scope, name);
      const logs = new Map(s.logs);
      const current = logs.get(k) ?? [];
      logs.set(k, [...current.slice(1 - MAX_LOG_CHUNKS), entry]);
      return { logs };
    }),

  setProcessStatus: (scope, name, status) =>
    set((s) => ({ processStatuses: new Map(s.processStatuses).set(key(scope, name), status) })),

  setProcessStatuses: (scope, statuses, before) =>
    set((s) => {
      const asked = before ?? s.processStatuses;
      const processStatuses = new Map(s.processStatuses);
      const tunnelUrls = new Map(s.tunnelUrls);
      const tunnelErrors = new Map(s.tunnelErrors);
      for (const name of new Set([...filterByScope(asked, scope).keys(), ...Object.keys(statuses)])) {
        const k = key(scope, name);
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
      next.set(key(scope, name), url);
      return { tunnelUrls: next, tunnelErrors: without(state.tunnelErrors, key(scope, name)) };
    }),

  setTunnelError: (scope, name, error) =>
    set((state) => ({
      tunnelUrls: without(state.tunnelUrls, key(scope, name)),
      tunnelErrors: new Map(state.tunnelErrors).set(key(scope, name), error),
    })),

  setTunnelUrls: (scope, urls) =>
    set((state) => {
      const next = new Map(state.tunnelUrls);
      for (const [name, url] of Object.entries(urls)) {
        next.set(key(scope, name), url);
      }
      return { tunnelUrls: next };
    }),

  clearTunnelUrl: (scope, name) =>
    set((state) => ({
      tunnelUrls: without(state.tunnelUrls, key(scope, name)),
      tunnelErrors: without(state.tunnelErrors, key(scope, name)),
    })),

  clearLogs: (scope, name) =>
    set((s) => {
      const logs = new Map(s.logs);
      logs.delete(key(scope, name));
      return { logs };
    }),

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
