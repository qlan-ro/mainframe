import { create } from 'zustand';
import { guardedLocalStorage } from '@/lib/guarded-storage';
import { personalId } from '../daemon/personal-worker';
import type { WorkerSetup } from './setups';

const KEY = 'mf:worker-ready';

function read(): WorkerSetup[] {
  try {
    const saved: unknown = JSON.parse(guardedLocalStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((s) => typeof s?.id === 'string' && Array.isArray(s.providers)) : [];
  } catch {
    return [];
  }
}

const useReady = create<{ setups: WorkerSetup[] }>(() => ({ setups: read() }));

function write(setups: WorkerSetup[]) {
  useReady.setState({ setups });
  guardedLocalStorage.setItem(KEY, JSON.stringify(setups));
}

const daemonIdOf = ({ workerId }: WorkerSetup) => workerId && personalId(workerId);

/** Personal workers whose setup finished and that nobody has used yet, by worker. */
export function useReadySetup(daemonId: string) {
  return useReady((s) => s.setups.find((setup) => daemonIdOf(setup) === daemonId));
}

export function offerTrial(setup: WorkerSetup) {
  write([...useReady.getState().setups.filter((s) => daemonIdOf(s) !== daemonIdOf(setup)), setup]);
}

/** Once the worker is used, put away or removed. */
export function endTrial(daemonId: string) {
  const { setups } = useReady.getState();
  if (setups.some((s) => daemonIdOf(s) === daemonId)) write(setups.filter((s) => daemonIdOf(s) !== daemonId));
}
