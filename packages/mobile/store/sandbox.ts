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
  appendLog: (projectId: string, name: string, entry: LogEntry) => void;
  setProcessStatus: (projectId: string, name: string, status: string) => void;
  setProcessStatuses: (projectId: string, statuses: Record<string, string>) => void;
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

  setProcessStatus: (projectId, name, status) =>
    set((s) => ({ processStatuses: new Map(s.processStatuses).set(key(projectId, name), status) })),

  setProcessStatuses: (projectId, statuses) =>
    set((s) => {
      const next = new Map(s.processStatuses);
      for (const [name, status] of Object.entries(statuses)) {
        next.set(key(projectId, name), status);
      }
      return { processStatuses: next };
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
