import { create } from 'zustand';
import type { WorkerProvider } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import { setupToast } from './view';

/** The Cloud project a project worker is for, as the owner chose it. */
export type SetupProject = { id: string; membershipId: string; name: string; accountId: string };
export type SetupStep = 'connect' | 'install' | 'pair' | 'register' | 'start' | 'providers' | 'signin' | 'check';

/** One worker being set up. Kept on this Mac until it's finished, so it holds no token, code or password. */
export type WorkerSetup = {
  id: string;
  name: string;
  /** Absent for a personal worker. */
  project?: SetupProject;
  /** The SSH login. Absent when an operator already prepared the server. */
  target?: string;
  /** A project worker's public ID. */
  publicId?: string;
  projectWide: boolean;
  /** Repeating a registration with the same ID can't register the worker twice. */
  requestId: string;
  providers: WorkerProvider[];
  done: SetupStep[];
  workerId?: string;
  cloudWorker?: { id: string; workspaceId: string };
  gatewayPort?: number;
};

const KEY = 'mf:worker-setups';

function read(): WorkerSetup[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as WorkerSetup[];
    return Array.isArray(saved)
      ? saved.filter((s) => typeof s?.id === 'string' && Array.isArray(s.done) && Array.isArray(s.providers))
      : [];
  } catch {
    return [];
  }
}

const useSetups = create<{ setups: WorkerSetup[] }>(() => ({ setups: read() }));

function write(setups: WorkerSetup[]) {
  useSetups.setState({ setups });
  try {
    localStorage.setItem(KEY, JSON.stringify(setups));
  } catch (error) {
    console.warn('[worker-setup] could not save the unfinished setups', error);
  }
}

export const useUnfinishedSetups = () => useSetups((s) => s.setups);
export const findSetup = (id: string) => useSetups.getState().setups.find((s) => s.id === id);

export function saveSetup(setup: WorkerSetup) {
  const all = useSetups.getState().setups;
  const index = all.findIndex((s) => s.id === setup.id);
  write(index < 0 ? [...all, setup] : all.map((s, i) => (i === index ? setup : s)));
}

export function removeSetup(id: string) {
  write(useSetups.getState().setups.filter((s) => s.id !== id));
}

export function discardSetup(setup: WorkerSetup) {
  removeSetup(setup.id);
  mfToast.dismissIfActive(setupToast(setup.id));
  mfToast.info(setupName(setup) + ' setup discarded', {
    description: setup.done.length ? 'What is already on the server stays there.' : undefined,
    action: { label: 'Undo', onClick: () => saveSetup(setup) },
  });
}

export const setupName = ({ name, target }: WorkerSetup) => name || target || 'Worker';

export function setupSteps({ project, target }: WorkerSetup): SetupStep[] {
  if (!project) return ['connect', 'install', 'pair', 'providers', 'signin', 'check'];
  if (!target) return ['register', 'check'];
  return ['connect', 'install', 'register', 'start', 'providers', 'signin', 'check'];
}

export const nextStep = (setup: WorkerSetup) => setupSteps(setup).find((step) => !setup.done.includes(step));
