import { useEffect } from 'react';
import { getHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { UseDaemonRegistryResult } from './use-daemon-registry';
import { isPersonalSsh } from './personal-worker';

const dropped = new Set<string>();
export function takeDropped(id: string) {
  return dropped.delete(id);
}

export function useWorkerDisconnect({ activeId, switchTo }: UseDaemonRegistryResult) {
  useEffect(() => {
    const api = getHost().personalWorkers;
    if (!api || !isPersonalSsh(activeId)) return;
    let active = true;
    const lost = (id: string) => {
      const worker = getActiveDaemon();
      if (!active || worker.id !== activeId || worker.id !== 'ssh:' + id) return;
      dropped.add(worker.id);
      void switchTo('local');
      mfToast.error('Lost the connection to ' + worker.label, {
        description: 'Reconnect in Settings → Account and workers. Running jobs can continue on the server.',
      });
    };
    const dispose = api.onDisconnected(lost);
    void dispose
      .then(async () => {
        const current = await api.list();
        if (!current.some((w) => 'ssh:' + w.workerId === activeId && w.baseUrl === getActiveDaemon().baseUrl))
          lost(activeId.slice(4));
      })
      .catch(() => lost(activeId.slice(4)));
    return () => {
      active = false;
      void dispose.then(
        (stop) => stop(),
        () => undefined,
      );
    };
  }, [activeId, switchTo]);
}
