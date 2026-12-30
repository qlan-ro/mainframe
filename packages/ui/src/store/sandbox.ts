/**
 * Sandbox Zustand store — launch process statuses and log output.
 *
 * processStatuses is keyed by scopeKey = buildLaunchScope(projectId, effectivePath)
 * so statuses from different projects / worktrees never bleed together.
 */
import { create } from 'zustand';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';

const LOG_CAP = 500;

let logSeq = 0;

export interface LogEntry {
  seq: number;
  scopeKey: string;
  name: string;
  data: string;
  stream: 'stdout' | 'stderr';
  /** Kept by the daemon and shown again, so the program no longer waits for an answer to it. */
  replayed?: boolean;
}

function appendOutput(logs: LogEntry[], entry: LogEntry) {
  const next = [...logs, entry];
  let count = 0;
  for (let i = next.length - 1; i >= 0; i--) {
    const item = next[i]!;
    if (item.scopeKey === entry.scopeKey && item.name === entry.name && ++count > LOG_CAP) {
      next.splice(i, 1);
      break;
    }
  }
  return next;
}

interface SandboxState {
  /** Keyed by scopeKey (= projectId:effectivePath), then by process name. */
  processStatuses: Record<string, Record<string, LaunchProcessStatus>>;
  /** When each launch was seen to start running. Absent for one that ran already. Keyed as `processStatuses`. */
  runningSince: Record<string, Record<string, number | undefined>>;
  logsOutput: LogEntry[];
  /**
   * Selected launch config name, keyed by scopeKey (= projectId:effectivePath)
   * so a selection never bleeds across projects / worktrees — mirrors
   * processStatuses. The toolbar picker derives its effective selection from the
   * active scope's entry, falling back to the first config.
   */
  selectedConfigByScope: Record<string, string>;
  /** Tracks which process was most recently started — used to auto-switch tabs. */
  lastStartedProcess: string | null;
  /** Tunnel URL per scope then config name (remote-daemon preview). */
  tunnelUrls: Record<string, Record<string, string>>;
  /** Tunnel failure reason per scope then config name. */
  tunnelErrors: Record<string, Record<string, string>>;

  /** Launches still running whose tab was closed: reading the launches again opens none for them. */
  closedTabs: Record<string, Record<string, boolean>>;

  setProcessStatus: (scopeKey: string, name: string, status: LaunchProcessStatus) => void;
  setTabClosed: (scopeKey: string, name: string, closed: boolean) => void;
  appendLog: (scopeKey: string, name: string, data: string, stream: 'stdout' | 'stderr', replayed?: boolean) => void;
  clearLogs: () => void;
  clearLogsForProcess: (scopeKey: string, name: string) => void;
  setSelectedConfig: (scopeKey: string, name: string) => void;
  setLastStartedProcess: (name: string | null) => void;
  setTunnelUrl: (scopeKey: string, name: string, url: string) => void;
  setTunnelError: (scopeKey: string, name: string, error: string) => void;
  clearTunnel: (scopeKey: string, name: string) => void;
  seedTunnelUrls: (scopeKey: string, urls: Record<string, string>) => void;
}

export const useSandboxStore = create<SandboxState>()((set, get) => ({
  processStatuses: {},
  runningSince: {},
  closedTabs: {},
  logsOutput: [],
  selectedConfigByScope: {},
  lastStartedProcess: null,
  tunnelUrls: {},
  tunnelErrors: {},

  setProcessStatus: (scopeKey, name, status) => {
    set((state) => {
      const before = state.processStatuses[scopeKey]?.[name];
      const kept = before === 'running' ? state.runningSince[scopeKey]?.[name] : before && Date.now();
      const since = status === 'running' ? kept : undefined;
      return {
        processStatuses: {
          ...state.processStatuses,
          [scopeKey]: { ...(state.processStatuses[scopeKey] ?? {}), [name]: status },
        },
        runningSince: { ...state.runningSince, [scopeKey]: { ...state.runningSince[scopeKey], [name]: since } },
      };
    });
    if ((status === 'stopped' || status === 'failed') && get().closedTabs[scopeKey]?.[name])
      get().setTabClosed(scopeKey, name, false);
  },

  setTabClosed: (scopeKey, name, closed) =>
    set((state) => ({
      closedTabs: { ...state.closedTabs, [scopeKey]: { ...state.closedTabs[scopeKey], [name]: closed } },
    })),

  appendLog: (scopeKey, name, data, stream, replayed) =>
    set((state) => ({
      logsOutput: appendOutput(state.logsOutput, { seq: ++logSeq, scopeKey, name, data, stream, replayed }),
    })),

  clearLogs: () => set({ logsOutput: [] }),

  clearLogsForProcess: (scopeKey, name) =>
    set((state) => ({
      logsOutput: state.logsOutput.filter((l) => !(l.scopeKey === scopeKey && l.name === name)),
    })),

  setSelectedConfig: (scopeKey, name) =>
    set((state) => ({
      selectedConfigByScope: { ...state.selectedConfigByScope, [scopeKey]: name },
    })),

  setLastStartedProcess: (name) => set({ lastStartedProcess: name }),

  setTunnelUrl: (scopeKey, name, url) =>
    set((state) => ({
      tunnelUrls: {
        ...state.tunnelUrls,
        [scopeKey]: { ...(state.tunnelUrls[scopeKey] ?? {}), [name]: url },
      },
    })),

  setTunnelError: (scopeKey, name, error) =>
    set((state) => {
      const nextUrls = { ...(state.tunnelUrls[scopeKey] ?? {}) };
      delete nextUrls[name];
      return {
        tunnelUrls: { ...state.tunnelUrls, [scopeKey]: nextUrls },
        tunnelErrors: {
          ...state.tunnelErrors,
          [scopeKey]: { ...(state.tunnelErrors[scopeKey] ?? {}), [name]: error },
        },
      };
    }),

  clearTunnel: (scopeKey, name) =>
    set((state) => {
      const nextUrls = { ...(state.tunnelUrls[scopeKey] ?? {}) };
      const nextErrs = { ...(state.tunnelErrors[scopeKey] ?? {}) };
      delete nextUrls[name];
      delete nextErrs[name];
      return {
        tunnelUrls: { ...state.tunnelUrls, [scopeKey]: nextUrls },
        tunnelErrors: { ...state.tunnelErrors, [scopeKey]: nextErrs },
      };
    }),

  seedTunnelUrls: (scopeKey, urls) =>
    set((state) => {
      const mergedUrls = { ...(state.tunnelUrls[scopeKey] ?? {}), ...urls };
      const nextErrs = { ...(state.tunnelErrors[scopeKey] ?? {}) };
      for (const name of Object.keys(urls)) delete nextErrs[name];
      return {
        tunnelUrls: { ...state.tunnelUrls, [scopeKey]: mergedUrls },
        tunnelErrors: { ...state.tunnelErrors, [scopeKey]: nextErrs },
      };
    }),
}));
