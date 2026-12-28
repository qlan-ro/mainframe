import { useRef, useState } from 'react';
import { useClone, type CloneJob } from '../session-moves/clone-project';
import { useLifetime, Stopped } from '../session-moves/follow';
import { workerApi } from './placement/worker-client';

export function useProjectClone(
  workerId: string,
  setBusy: (busy: boolean) => void,
  done: (id: string) => Promise<void>,
) {
  const { clone, progress } = useClone();
  const life = useLifetime();
  const running = useRef<AbortController>(undefined);
  const [error, setError] = useState('');
  async function start(job: CloneJob) {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    const signal = AbortSignal.any([controller.signal, life.signal()]);
    setBusy(true);
    setError('');
    try {
      const api = await workerApi(workerId);
      if (signal.aborted) return;
      await done(await clone(api.clones, job, signal));
    } catch (e) {
      if (!(e instanceof Stopped)) setError(e instanceof Error ? e.message : 'Couldn’t clone this repository.');
    } finally {
      running.current = undefined;
      setBusy(false);
    }
  }
  return { start, progress, error, stop: () => running.current?.abort() };
}
