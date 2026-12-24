import { create } from 'zustand';

interface LogEntry {
  timestamp: number;
  level: 'info' | 'warn' | 'error';
  text: string;
}

/** Composite key: `${projectId}:${name}` */
function key(projectId: string, name: string): string {
  return `${projectId}:${name}`;
}

function isLive(status: string): boolean {
  return status === 'running' || status === 'starting';
}

function without<V>(map: Map<string, V>, k: string): Map<string, V> {
  const next = new Map(map);
  next.delete(k);
  return next;
}

interface StatusRead {
  folder: string;
  /** The statuses when the daemon was asked. */
  before: Map<string, string>;
}

interface SandboxState {
  logs: Map<string, LogEntry[]>;
  processStatuses: Map<string, string>;
  /** The folder each status came from. A server in a worktree has the same key as the project folder's. */
  processFolders: Map<string, string>;
  tunnelUrls: Map<string, string>;
  /** Why a running config has no tunnel to preview it through. */
  tunnelErrors: Map<string, string>;
  consoleVisible: boolean;
  appendLog: (projectId: string, name: string, entry: LogEntry) => void;
  setProcessStatus: (projectId: string, name: string, status: string, folder?: string) => void;
  /** What the daemon lists is all that runs in the folder it was asked about. */
  setProcessStatuses: (projectId: string, statuses: Record<string, string>, asked?: StatusRead) => void;
  setTunnelUrl: (projectId: string, name: string, url: string) => void;
  setTunnelError: (projectId: string, name: string, error: string) => void;
  setTunnelUrls: (projectId: string, urls: Record<string, string>) => void;
  /** Drops the address and any error with it, so the next run starts clean. */
  clearTunnelUrl: (projectId: string, name: string) => void;
  clearLogs: (projectId: string, name: string) => void;
  toggleConsole: () => void;
  setConsoleVisible: (visible: boolean) => void;
}

export const useSandboxStore = create<SandboxState>((set) => ({
  logs: new Map(),
  processStatuses: new Map(),
  processFolders: new Map(),
  tunnelUrls: new Map(),
  tunnelErrors: new Map(),
  consoleVisible: false,

  appendLog: (projectId, name, entry) =>
    set((s) => {
      const k = key(projectId, name);
      const logs = new Map(s.logs);
      const current = logs.get(k) ?? [];
      logs.set(k, [...current.slice(-500), entry]);
      return { logs };
    }),

  setProcessStatus: (projectId, name, status, folder) =>
    set((s) => ({
      processStatuses: new Map(s.processStatuses).set(key(projectId, name), status),
      processFolders: folder ? new Map(s.processFolders).set(key(projectId, name), folder) : s.processFolders,
    })),

  setProcessStatuses: (projectId, statuses, asked) =>
    set((s) => {
      const before = asked?.before ?? s.processStatuses;
      const processStatuses = new Map(s.processStatuses);
      const processFolders = new Map(s.processFolders);
      const tunnelUrls = new Map(s.tunnelUrls);
      const tunnelErrors = new Map(s.tunnelErrors);
      for (const name of new Set([...filterByProject(before, projectId).keys(), ...Object.keys(statuses)])) {
        const k = key(projectId, name);
        // An event that came since the daemon was asked is newer than its answer.
        if (s.processStatuses.get(k) !== before.get(k)) continue;
        const status = statuses[name] ?? 'stopped';
        const folder = s.processFolders.get(k);
        // The answer says nothing about a worktree's server.
        if (asked && folder && folder !== asked.folder && !isLive(status)) continue;
        processStatuses.set(k, status);
        if (asked) processFolders.set(k, asked.folder);
        if (isLive(status)) continue;
        tunnelUrls.delete(k);
        tunnelErrors.delete(k);
      }
      return { processStatuses, processFolders, tunnelUrls, tunnelErrors };
    }),

  setTunnelUrl: (projectId, name, url) =>
    set((state) => {
      const next = new Map(state.tunnelUrls);
      next.set(key(projectId, name), url);
      return { tunnelUrls: next, tunnelErrors: without(state.tunnelErrors, key(projectId, name)) };
    }),

  setTunnelError: (projectId, name, error) =>
    set((state) => ({
      tunnelUrls: without(state.tunnelUrls, key(projectId, name)),
      tunnelErrors: new Map(state.tunnelErrors).set(key(projectId, name), error),
    })),

  setTunnelUrls: (projectId, urls) =>
    set((state) => {
      const next = new Map(state.tunnelUrls);
      for (const [name, url] of Object.entries(urls)) {
        next.set(key(projectId, name), url);
      }
      return { tunnelUrls: next };
    }),

  clearTunnelUrl: (projectId, name) =>
    set((state) => ({
      tunnelUrls: without(state.tunnelUrls, key(projectId, name)),
      tunnelErrors: without(state.tunnelErrors, key(projectId, name)),
    })),

  clearLogs: (projectId, name) =>
    set((s) => {
      const logs = new Map(s.logs);
      logs.delete(key(projectId, name));
      return { logs };
    }),

  toggleConsole: () => set((s) => ({ consoleVisible: !s.consoleVisible })),
  setConsoleVisible: (visible) => set({ consoleVisible: visible }),
}));

/** Filter store maps to entries matching a given projectId prefix. */
export function filterByProject<V>(map: Map<string, V>, projectId: string): Map<string, V> {
  const prefix = `${projectId}:`;
  const result = new Map<string, V>();
  for (const [k, v] of map) {
    if (k.startsWith(prefix)) result.set(k.slice(prefix.length), v);
  }
  return result;
}
