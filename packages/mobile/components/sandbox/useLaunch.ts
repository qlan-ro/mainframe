import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { getLaunchConfigs, getLaunchStatus, startLaunch, stopLaunch, type LaunchConfigRow } from '../../lib/api';
import { daemonClient } from '../../lib/daemon-client';
import { launchScope, useSandboxStore } from '../../store/sandbox';

type Loading = 'loading' | 'ready' | 'failed';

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
    Promise.all([getLaunchConfigs(projectId, chatId), getLaunchStatus(projectId, chatId)]).then(
      ([found, { statuses, tunnelUrls, effectivePath }]) => {
        if (!current) return;
        const folder = launchScope(projectId, effectivePath);
        const { setProcessStatuses, setTunnelUrls } = useSandboxStore.getState();
        setProcessStatuses(folder, statuses, before);
        if (tunnelUrls) setTunnelUrls(folder, tunnelUrls);
        setScope(folder);
        setConfigs(found);
        setState('ready');
      },
      (err: unknown) => {
        console.warn('[sandbox] failed to load launch configs:', err);
        if (current) setState('failed');
      },
    );
    return () => {
      current = false;
    };
  }, [projectId, chatId, attempt]);

  return { configs, scope, state, reload };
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
