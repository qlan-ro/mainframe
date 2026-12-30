import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { launchList } from '@qlan-ro/mainframe-client-core/projects/launch-list';
import { getLaunchConfigs, getLaunchStatus, startLaunch, stopLaunch, type LaunchConfigRow } from '../../lib/api';
import { daemonClient } from '../../lib/daemon-client';
import { filterByScope, isLive, launchScope, useSandboxStore } from '../../store/sandbox';

type Loading = 'loading' | 'ready' | 'failed';

/** Reads both. A part that failed is undefined: a deleted worktree has statuses still, and no configs. */
function readLaunch(projectId: string, chatId: string | undefined) {
  const failed = (err: unknown): undefined => {
    console.warn('[sandbox] failed to load launch configs or statuses:', err);
    return undefined;
  };
  return Promise.all([
    getLaunchConfigs(projectId, chatId).catch(failed),
    getLaunchStatus(projectId, chatId).catch(failed),
  ]);
}

/** The rows to list, with what runs in `scope` without a config, so it can still be stopped. */
function useLaunchRows(configs: LaunchConfigRow[], scope: string) {
  const processStatuses = useSandboxStore((s) => s.processStatuses);
  const [all, setAll] = useState(false);
  const toggle = useCallback(() => setAll((shown) => !shown), []);
  const rows = useMemo(() => {
    const statuses = filterByScope(processStatuses, scope);
    const unlisted = [...statuses]
      .filter(([name, status]) => isLive(status) && !configs.some((config) => config.name === name))
      .map(([name]) => ({ name, command: '', preview: false, unlisted: true }));
    return launchList([...configs, ...unlisted], (name) => (statuses.get(name) ?? 'stopped') !== 'stopped', all);
  }, [configs, scope, processStatuses, all]);
  return { configs: rows.shown, more: rows.more, toggle };
}

/**
 * The launch configs of the folder the chat works in and what runs there now, read when the screen opens, after a
 * reconnect and on `reload`. `scope` is that folder's key in the sandbox store, empty until the daemon names it.
 */
export function useLaunchConfigs(projectId: string | undefined, chatId: string | undefined) {
  const [configs, setConfigs] = useState<LaunchConfigRow[]>([]);
  const [scope, setScope] = useState('');
  const [state, setState] = useState<Loading>('loading');
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => daemonClient.onConnectionChange((connected) => connected && reload()), [reload]);

  useEffect(() => {
    if (!projectId) return;
    let current = true;
    setState('loading');
    const before = useSandboxStore.getState().processStatuses;
    void readLaunch(projectId, chatId).then(([found, status]) => {
      if (!current) return;
      setState(found && status ? 'ready' : 'failed');
      if (!status) return;
      const folder = launchScope(projectId, status.effectivePath);
      const { setProcessStatuses, setTunnelUrls } = useSandboxStore.getState();
      setProcessStatuses(folder, status.statuses, before);
      if (status.tunnelUrls) setTunnelUrls(folder, status.tunnelUrls);
      setScope(folder);
      if (found) setConfigs(found);
    });
    return () => {
      current = false;
    };
  }, [projectId, chatId, attempt]);

  return { ...useLaunchRows(configs, scope), scope, state, reload };
}

/** Starts and stops one config at a time each. A refusal is shown: the row keeps its old state and says nothing. */
export function useLaunchActions(projectId: string | undefined, chatId: string | undefined) {
  const pending = useRef(new Set<string>());
  const act = useCallback(
    async (verb: 'start' | 'stop' | 'restart', name: string) => {
      if (!projectId || pending.current.has(name)) return;
      pending.current.add(name);
      try {
        if (verb !== 'start') await stopLaunch(projectId, name, chatId);
        if (verb !== 'stop') await startLaunch(projectId, name, chatId);
      } catch (err) {
        console.warn(`[sandbox] ${verb} failed:`, err);
        Alert.alert(`Could not ${verb} ${name}`, err instanceof Error ? err.message : undefined);
      } finally {
        pending.current.delete(name);
      }
    },
    [projectId, chatId],
  );
  return {
    start: useCallback((name: string) => void act('start', name), [act]),
    stop: useCallback((name: string) => void act('stop', name), [act]),
    restart: useCallback((name: string) => void act('restart', name), [act]),
  };
}
