/**
 * use-launch-configs — fetch and refresh launch configs + statuses.
 *
 * Takes the active {port, projectId, chatId, draftFolder} explicitly so it works both inside
 * the workspace surface (context-derived) and in the shell MainToolbar (prop-derived).
 * Fetches both configs and the current process statuses in a single effect, again
 * after the chat worked or the daemon came back, and exposes a `refetch` callback
 * for manual refresh.
 */
import { useEffect, useCallback, useRef, useState } from 'react';
import { folderScope, type GitScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import {
  fetchLaunchConfigs,
  fetchLaunchStatuses,
  type LaunchOutputEntry,
  type LaunchStatusData,
} from '@/lib/api/launch';
import { reseedOnReconnect } from '@/app/reseed-on-reconnect';
import { errorMessage } from '@/lib/error-message';
import { daemonWs } from '@/lib/daemon/ws-client';
import { useSandboxStore } from '@/store/sandbox';
import { useLayoutStore } from '@/store/layout';
import { buildLaunchScope } from '@/lib/launch-scope';
import { useTreeSignals } from '@/features/review/use-tree-signals';
import { isLaunchStatusLive } from './derive-launch-control';
import { openLaunchPage, withPage } from '@/store/launch-pages';
import { runTabForConfig } from './run-tab-for-config';

export type LaunchConfigsState = 'loading' | 'ready' | 'failed';

export interface UseLaunchConfigsResult {
  configs: LaunchConfiguration[];
  /** Whether `configs` is this chat's list, or it is still being read or couldn't be. */
  configsState: LaunchConfigsState;
  /** Why the last read failed. */
  configsFailure?: string;
  /** `configs` is still the last chat's, whose worktree can be another: nothing may be started from it. */
  isLastChats: boolean;
  statusData: LaunchStatusData | null;
  refetch: () => void;
}

/**
 * Apply one fetched config's status to the shared store, and return the one that holds.
 *
 * A WS `launch.status` event can update the store while the REST fetch that
 * produced `status` was still in flight (e.g. Stop clicked right after the
 * toolbar's popover reopens and calls `refetch()`, or a fresh mount of this
 * hook racing a launch failing) — that live update is strictly more current
 * than this REST snapshot. `preScopeStatuses` is what the store held for this
 * scope right before the fetch started; if the live value has since diverged
 * from it, a WS event won the race and this stale `status` must not clobber
 * it — the live value is the one returned.
 */
function reconcileFetchedStatus(
  name: string,
  status: LaunchProcessStatus,
  scope: string,
  preScopeStatuses: Record<string, LaunchProcessStatus>,
): LaunchProcessStatus {
  const sandbox = useSandboxStore.getState();
  const liveStatus = sandbox.processStatuses[scope]?.[name];
  const supersededByWs = liveStatus !== undefined && liveStatus !== preScopeStatuses[name];
  if (supersededByWs) return liveStatus;
  sandbox.setProcessStatus(scope, name, status);
  if (!isLaunchStatusLive(status)) sandbox.clearTunnel(scope, name);
  return status;
}

/**
 * Seed a config's console output from the daemon's buffered replay
 * (`LaunchManager.getOutputBuffer`, returned as `outputBuffer` on the status
 * fetch) — but only when nothing has appeared yet for this scope+name. This
 * closes the gap where a fast subprocess's entire lifecycle (spawn → stdout →
 * exit) finishes before a console pane's live WS delivery is observed, without
 * ever duplicating output a live `launch.output` event already delivered.
 */
function seedOutputBuffer(scope: string, name: string, entries: LaunchOutputEntry[] | undefined): void {
  if (!entries || entries.length === 0) return;
  const sandbox = useSandboxStore.getState();
  const hasLiveEntries = sandbox.logsOutput.some((l) => l.scopeKey === scope && l.name === name);
  if (hasLiveEntries) return;
  for (const entry of entries) {
    sandbox.appendLog(scope, name, entry.data, entry.stream, true);
  }
}

/**
 * Puts what the daemon answered into the shared stores: tunnel URLs and statuses,
 * and what `restore` names of the run tabs and output too.
 */
function syncLaunchStores(
  projectId: string,
  configs: LaunchConfiguration[],
  statuses: LaunchStatusData,
  preFetchStatuses: Record<string, Record<string, LaunchProcessStatus>>,
  restore: { tabs: boolean; output: boolean },
): void {
  const scope = buildLaunchScope(projectId, statuses.effectivePath);
  // workspace tabs already open FOR THIS SCOPE, keyed by config name (don't
  // re-add/re-focus). Scope-scoped so a same-named config running in
  // another project/worktree still gets reconciled into its own tab.
  const tabbed = new Set(
    (useLayoutStore.getState().run?.panes ?? []).flatMap((p) =>
      p.tabs
        .filter((t) => t.scopeKey === scope)
        .map((t) => t.config)
        .filter((c): c is string => Boolean(c)),
    ),
  );

  for (const [name, page] of Object.entries(statuses.pages ?? {})) openLaunchPage(scope, name, page);
  const preScopeStatuses = preFetchStatuses[scope] ?? {};
  // A daemon that restarted no longer lists what ran before: that is stopped.
  for (const name of new Set([...Object.keys(preScopeStatuses), ...Object.keys(statuses.statuses)])) {
    const status = (statuses.statuses[name] ?? 'stopped') as LaunchProcessStatus;
    const current = reconcileFetchedStatus(name, status, scope, preScopeStatuses);
    // A running/starting config must have a tab in the workspace surface —
    // reconcile one if missing (e.g. after an app restart, where the run panes
    // are empty but the process is still alive), unless the user closed it.
    const config = configs.find((c) => c.name === name);
    const closed = useSandboxStore.getState().closedTabs[scope]?.[name];
    if (restore.tabs && config && isLaunchStatusLive(current) && !tabbed.has(name) && !closed) {
      useLayoutStore.getState().addRunTab(runTabForConfig(withPage(config, statuses.pages?.[name]), scope));
    }
    if (restore.output) seedOutputBuffer(scope, name, statuses.outputBuffer?.[name]);
  }
  // Seed tunnel URLs (remote-daemon preview): the WS launch.tunnel event
  // only fires once on tunnel creation, so a client that subscribes later
  // (reload, reconnect, tab opened after the tunnel came up) relies on this
  // status-fetch seed to learn the URL.
  useSandboxStore.getState().seedTunnelUrls(scope, statuses.tunnelUrls);
}

/** What was read for one project and chat or picked folder, which can have configurations of its own. */
interface LaunchAnswer {
  key: string;
  /** The worker and project. */
  place: string;
  /** The read it answers. */
  tick: number;
  state: LaunchConfigsState;
  failure?: string;
  configs: LaunchConfiguration[];
  statusData: LaunchStatusData | null;
}

const NOTHING_READ: Omit<LaunchAnswer, 'key' | 'place' | 'tick'> = { state: 'loading', configs: [], statusData: null };
/** How long another chat of the project shows the last one's list while its own is read. */
const KEEP_MS = 1000;

function useShownAnswer(answer: LaunchAnswer | undefined, key: string, place: string) {
  const [overdue, setOverdue] = useState<string>();
  const own = answer?.key === key;
  const isLastChats = !own && answer?.place === place && answer.state === 'ready' && overdue !== key;
  useEffect(() => {
    if (!isLastChats) return;
    const timer = setTimeout(() => setOverdue(key), KEEP_MS);
    return () => clearTimeout(timer);
  }, [isLastChats, key]);
  return { ...(answer && (own || isLastChats) ? answer : NOTHING_READ), isLastChats };
}

/**
 * Every scope's statuses before a fetch starts — see `reconcileFetchedStatus`'s
 * docstring for why this is needed. Guarded: a harness that stubs the sandbox
 * store as a bare selector hook (no `getState`) shouldn't crash the effect over a
 * snapshot that only matters for the staleness comparison.
 */
function statusesBeforeFetch(): Record<string, Record<string, LaunchProcessStatus>> {
  try {
    return useSandboxStore.getState().processStatuses;
  } catch {
    return {}; /* expected: sandbox store may be mocked without getState in tests */
  }
}

/** Reads both. A part that failed is undefined: a deleted worktree has statuses still, and no configurations. */
async function readLaunch(port: number, projectId: string, scope: string | GitScope | undefined) {
  let failure: string | undefined;
  const failed = (err: unknown): undefined => {
    console.warn('[launch] configs/statuses fetch failed', err);
    failure ??= errorMessage(err);
    return undefined;
  };
  const [configs, statusData] = await Promise.all([
    fetchLaunchConfigs(port, projectId, scope).catch(failed),
    fetchLaunchStatuses(port, projectId, scope).catch(failed),
  ]);
  return { configs, statusData, failure };
}

export function useLaunchConfigs(
  port: number,
  projectId: string | undefined,
  chatId: string | undefined,
  draftFolder: string | undefined,
): UseLaunchConfigsResult {
  const place = JSON.stringify([port, projectId]);
  const key = JSON.stringify([place, chatId, draftFolder]);
  const [answer, setAnswer] = useState<LaunchAnswer>();
  const [tick, setTick] = useState(0);
  // The key whose tabs and output were brought back: a reread nobody asked for leaves what was closed or cleared since.
  const restored = useRef<{ tabs?: string; output?: string }>({});

  const reread = useCallback(() => setTick((t) => t + 1), []);
  const refetch = useCallback(() => {
    restored.current = {};
    reread();
  }, [reread]);
  const reading = answer?.key !== key || answer?.tick !== tick;
  useTreeSignals({ active: projectId != null, reading, chatId, refetch: reread });
  useEffect(() => reseedOnReconnect(daemonWs, reread), [reread]);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    const preFetchStatuses = statusesBeforeFetch();

    void readLaunch(port, projectId, folderScope(chatId, draftFolder)).then(({ configs, statusData, failure }) => {
      if (cancelled) return;
      setAnswer((last) => {
        const kept = last?.key === key ? last : NOTHING_READ;
        const read = statusData ? { configs: configs ?? kept.configs, statusData } : {};
        return { ...kept, ...read, key, place, tick, failure, state: configs && statusData ? 'ready' : 'failed' };
      });
      if (!statusData) return;
      const { tabs, output } = restored.current;
      const restore = { tabs: tabs !== key, output: output !== key };
      syncLaunchStores(projectId, configs ?? [], statusData, preFetchStatuses, restore);
      restored.current = { tabs: configs ? key : tabs, output: key };
    });

    return () => {
      cancelled = true;
    };
  }, [port, projectId, chatId, draftFolder, key, place, tick]);

  const { configs, state, failure, statusData, isLastChats } = useShownAnswer(answer, key, place);
  return { configs, configsState: state, configsFailure: failure, isLastChats, statusData, refetch };
}
