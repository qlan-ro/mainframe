import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { getLaunchConfigs, getLaunchStatus, startLaunch, stopLaunch, type LaunchConfigRow } from '../../lib/api';
import { useSandboxStore } from '../../store/sandbox';

type Loading = 'loading' | 'ready' | 'failed';

/** The project's launch configs and what runs now, read when the screen opens and again on `reload`. */
export function useLaunchConfigs(projectId: string | undefined) {
  const [configs, setConfigs] = useState<LaunchConfigRow[]>([]);
  const [state, setState] = useState<Loading>('loading');
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!projectId) return;
    let current = true;
    setState('loading');
    getLaunchConfigs(projectId).then(
      (found) => {
        if (!current) return;
        setConfigs(found);
        setState('ready');
      },
      (err: unknown) => {
        console.warn('[sandbox] failed to load launch configs:', err);
        if (current) setState('failed');
      },
    );
    getLaunchStatus(projectId)
      .then(({ statuses, tunnelUrls }) => {
        const { setProcessStatuses, setTunnelUrls } = useSandboxStore.getState();
        setProcessStatuses(projectId, statuses);
        if (tunnelUrls) setTunnelUrls(projectId, tunnelUrls);
      })
      .catch((err: unknown) => console.warn('[sandbox] failed to load launch statuses:', err));
    return () => {
      current = false;
    };
  }, [projectId, attempt]);

  return { configs, state, reload };
}

/** Starts and stops one config at a time each. A refusal is shown: the row keeps its old state and says nothing. */
export function useLaunchActions(projectId: string | undefined) {
  const pending = useRef(new Set<string>());
  const act = useCallback(
    async (verb: 'start' | 'stop' | 'restart', name: string) => {
      if (!projectId || pending.current.has(name)) return;
      pending.current.add(name);
      try {
        if (verb !== 'start') await stopLaunch(projectId, name);
        if (verb !== 'stop') await startLaunch(projectId, name);
      } catch (err) {
        console.warn(`[sandbox] ${verb} failed:`, err);
        Alert.alert(`Could not ${verb} ${name}`, err instanceof Error ? err.message : undefined);
      } finally {
        pending.current.delete(name);
      }
    },
    [projectId],
  );
  return {
    start: useCallback((name: string) => void act('start', name), [act]),
    stop: useCallback((name: string) => void act('stop', name), [act]),
    restart: useCallback((name: string) => void act('restart', name), [act]),
  };
}
