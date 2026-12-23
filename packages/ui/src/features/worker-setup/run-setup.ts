import { create } from 'zustand';
import type { WorkerProvider } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import { SetupError, stepError } from './step-text';
import { findSetup, nextStep, removeSetup, saveSetup, setupName, type SetupStep, type WorkerSetup } from './setups';
import { RUN } from './steps';
import { setupOnScreen, showSetup } from './view';

export type SetupRun =
  | { state: 'running' | 'waiting' | 'paused'; step: SetupStep }
  | { state: 'failed'; step: SetupStep; message: string; without?: WorkerProvider; address?: string }
  | { state: 'finished'; setup: WorkerSetup };

/** Lives outside React: a step goes on when the wizard closes or the active worker changes. */
const useRuns = create<{ runs: Record<string, SetupRun | undefined>; registered: number }>(() => ({
  runs: {},
  registered: 0,
}));
export const useSetupRun = (id: string) => useRuns((s) => s.runs[id]);
/** Grows with each worker registered here, so an open worker list knows to load again. */
export const useRegisteredCount = () => useRuns((s) => s.registered);

const put = (id: string, run: SetupRun) => useRuns.setState((s) => ({ runs: { ...s.runs, [id]: run } }));

function finish(setup: WorkerSetup) {
  removeSetup(setup.id);
  put(setup.id, { state: 'finished', setup });
  if (setupOnScreen() === setup.id) return;
  mfToast.success(setupName(setup) + ' is ready', {
    action: { label: 'Show', onClick: () => showSetup(setup.id) },
  });
}

function complete(id: string, step: SetupStep, patch: Partial<WorkerSetup>) {
  const setup = findSetup(id);
  if (setup) saveSetup({ ...setup, ...patch, done: [...setup.done, step] });
  if (step === 'register') useRuns.setState((s) => ({ registered: s.registered + 1 }));
}

/** Runs one step. Resolves true when the next one can start. */
async function advance(setup: WorkerSetup, step: SetupStep) {
  const { id } = setup;
  put(id, { state: 'running', step });
  try {
    const result = await RUN[step](setup);
    if (result !== 'wait') {
      complete(id, step, result);
      return true;
    }
    put(id, { state: 'waiting', step });
  } catch (error) {
    const { without, address } = error instanceof SetupError ? error : {};
    put(id, { state: 'failed', step, message: stepError(step, error), without, address });
  }
  return false;
}

/** Continues from the first unfinished step. Stops between steps once the wizard is closed. */
export async function runSetup(id: string) {
  if (useRuns.getState().runs[id]?.state === 'running') return;
  for (;;) {
    const setup = findSetup(id);
    if (!setup) return;
    const step = nextStep(setup);
    if (!step) return finish(setup);
    if (setupOnScreen() !== id) return put(id, { state: 'paused', step });
    if (!(await advance(setup, step))) return;
  }
}

export const unfinishedToast = (id: string) => 'worker-setup-' + id;

export function resumeSetup(id: string) {
  mfToast.dismiss(unfinishedToast(id));
  showSetup(id);
  void runSetup(id);
}

export function continueWithout(id: string, provider: WorkerProvider) {
  const setup = findSetup(id);
  if (setup) saveSetup({ ...setup, providers: setup.providers.filter((p) => p !== provider) });
  void runSetup(id);
}

/** Goes on with the providers that are signed in and leaves the others for later. */
export function acceptSignIn(id: string, ready: WorkerProvider[]) {
  complete(id, 'signin', { providers: ready });
  void runSetup(id);
}
