/**
 * use-launch-actions — the shared launch behavior consumed by the session
 * panel's Launch section and rail, the workspace tab strip, and its empty state.
 *
 * Wraps `useLaunchConfigs` (fetch) with the per-scope process statuses, the
 * selected-config state, and the start/stop handlers. Starting any config opens
 * (or focuses) its own workspace tab — a `preview` webview tab for `preview:true`
 * configs, a full-space `console` tab for process configs. There is no pure
 * select: starting a config is what records it as the selected one, so the
 * rail's quick action targets whatever you last ran.
 */
import { useCallback } from 'react';
import { failureDetails } from '@/lib/toast-failure';
import { failureNotice } from '@/lib/failure-notice';
import { mfToast } from '@/lib/toast';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { startLaunchConfig, stopLaunchConfig } from '@/lib/api/launch';
import { buildLaunchScope } from '@/lib/launch-scope';
import { useSandboxStore } from '@/store/sandbox';
import { useLayoutStore } from '@/store/layout';
import { setConsoleDrawerOpen } from './console-drawer';
import { isLaunchStatusLive } from './derive-launch-control';
import { useLaunchConfigs, type LaunchConfigsState } from './use-launch-configs';
import { useLaunchPages, withPage } from '@/store/launch-pages';
import { runTabForConfig } from './run-tab-for-config';

export interface UseLaunchActionsResult {
  configs: LaunchConfiguration[];
  configsState: LaunchConfigsState;
  configsFailure?: string;
  /** Status by config name for the active project/worktree scope. */
  scopeStatuses: Record<string, LaunchProcessStatus>;
  selectedConfigName: string | null;
  handleLaunch: (config: LaunchConfiguration) => void;
  /** What a click on a config's row does: opens the console of a live one, starts any other. */
  handleActivate: (config: LaunchConfiguration, inspect?: boolean) => void;
  handleStop: (config: LaunchConfiguration) => void;
  refetch: () => void;
}

/** Adds each live server whose configuration was removed, or deleted with its worktree: it is still there to stop. */
function withUnlisted(
  configs: LaunchConfiguration[],
  statuses: Record<string, LaunchProcessStatus>,
): LaunchConfiguration[] {
  const unlisted = Object.keys(statuses).filter(
    (name) => isLaunchStatusLive(statuses[name]) && !configs.some((config) => config.name === name),
  );
  if (unlisted.length === 0) return configs;
  const bare = { runtimeExecutable: '', runtimeArgs: [], port: null, url: null };
  return [...configs, ...unlisted.map((name) => ({ ...bare, name }))];
}

export function useLaunchActions(
  port: number,
  projectId: string | undefined,
  chatId: string | undefined,
  draftFolder: string | undefined,
): UseLaunchActionsResult {
  const read = useLaunchConfigs(port, projectId, chatId, draftFolder);
  const { configsState, configsFailure, isLastChats, statusData, refetch } = read;
  const processStatuses = useSandboxStore((s) => s.processStatuses);
  const pages = useLaunchPages((s) => s.pages);
  const selectedConfigByScope = useSandboxStore((s) => s.selectedConfigByScope);
  const setSelectedConfig = useSandboxStore((s) => s.setSelectedConfig);
  const addRunTab = useLayoutStore((s) => s.addRunTab);

  const scopeKey =
    projectId && statusData?.effectivePath ? buildLaunchScope(projectId, statusData.effectivePath) : null;
  const scopeStatuses: Record<string, LaunchProcessStatus> = scopeKey ? (processStatuses[scopeKey] ?? {}) : {};

  const configs = read.configs.map((config) => {
    const live = isLaunchStatusLive(scopeStatuses[config.name]);
    return withPage(config, live && scopeKey ? pages[scopeKey]?.[config.name] : undefined);
  });

  // Effective selection: the active scope's stored config IF it still exists in
  // the current project's configs, else the first config. This guarantees the
  // picker always reflects the active project — a stale name from a previously
  // active project (or one that's since been removed) never sticks — and that a
  // real config is selected by default rather than a hard-coded placeholder.
  const storedName = scopeKey ? selectedConfigByScope[scopeKey] : undefined;
  const selectedConfig = configs.find((c) => c.name === storedName) ?? configs[0];
  const selectedConfigName = selectedConfig?.name ?? null;

  const handleLaunch = useCallback(
    async (config: LaunchConfiguration) => {
      if (!projectId || isLastChats) return;
      if (scopeKey) setSelectedConfig(scopeKey, config.name);
      // Every launch config opens (or focuses, via addRunTab's dedup) its own Run
      // tab: a `preview` config gets a webview tab, a process config gets a
      // full-space `console` tab. Distinct configs never share a tab. The tab
      // carries the launch scope so its console/status survive a later switch to
      // a chat that doesn't resolve to this scope.
      addRunTab(runTabForConfig(config, scopeKey));
      const scope = folderScope(chatId, draftFolder);
      const failed = failureNotice('launch', projectId, scope, config.name);
      try {
        await startLaunchConfig(port, projectId, config.name, scope);
        failed.clear();
      } catch (err) {
        mfToast.error(`Failed to start "${config.name}": ${err instanceof Error ? err.message : String(err)}`, {
          id: failed.id,
        });
        console.warn('[launch] start failed', err);
      } finally {
        // Re-sync from the daemon's REST status right after starting. This is
        // the ONLY code path that seeds a fast/short-lived config's buffered
        // console output (`useLaunchConfigs`'s `seedOutputBuffer`, which only
        // runs inside its own fetch effect) — without it, a config launched
        // from the workspace's own empty-state card or add-menu (as opposed to reopening
        // the toolbar's launch popover, which already called refetch()) never
        // picks up output from a process whose whole lifecycle finished before
        // any live WS delivery was observed.
        refetch();
      }
    },
    [port, projectId, chatId, draftFolder, isLastChats, scopeKey, addRunTab, setSelectedConfig, refetch],
  );

  const handleStop = useCallback(
    async (config: LaunchConfiguration) => {
      if (!projectId || isLastChats) return;
      try {
        await stopLaunchConfig(port, projectId, config.name, folderScope(chatId, draftFolder));
      } catch (err) {
        mfToast.error(
          `Couldn’t stop ${config.name}`,
          failureDetails(err, 'The worker couldn’t confirm that the process stopped.'),
        );
        console.warn('[launch] stop failed', err);
      } finally {
        // The daemon's stop route fully awaits the process's actual exit (or
        // the SIGKILL fallback) before responding, so by the time this promise
        // settles the daemon is unambiguously in its terminal status — refetch
        // here re-syncs the toolbar/picker from that authoritative REST read,
        // independent of whether the push-side `launch.status` WS event was
        // observed by every mounted consumer of this scope.
        refetch();
      }
    },
    [port, projectId, chatId, draftFolder, isLastChats, refetch],
  );

  const handleActivate = (config: LaunchConfiguration, inspect = false) => {
    if (isLastChats) return;
    if (!inspect && !isLaunchStatusLive(scopeStatuses[config.name])) return handleLaunch(config);
    addRunTab(runTabForConfig(config, scopeKey));
    // A preview's console is the drawer under the page.
    if (config.preview && scopeKey) setConsoleDrawerOpen(scopeKey, config.name, true);
  };

  return {
    configs: withUnlisted(configs, scopeStatuses),
    configsState,
    configsFailure,
    scopeStatuses,
    selectedConfigName,
    handleLaunch,
    handleActivate,
    handleStop,
    refetch,
  };
}
