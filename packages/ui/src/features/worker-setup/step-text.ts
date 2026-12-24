import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { WorkerProvider } from '@qlan-ro/mainframe-types';
import { nativeMessage } from '../daemon/personal-worker';
import { PROVIDER_NAMES } from '../daemon/worker-providers';
import { workerFailure, type WorkerFailure } from '../project-workers/worker-state';
import { setupName, type SetupStep, type WorkerSetup } from './setups';

/** A failure already worded for the person. `without` is a provider the setup can go on without. */
export class SetupError extends Error {
  constructor(
    message: string,
    readonly without?: WorkerProvider,
    /** The address that didn't answer, shown on a line of its own. */
    readonly address?: string,
  ) {
    super(message);
  }
}

export const providerNames = (providers: WorkerProvider[]) =>
  providers.map((p) => PROVIDER_NAMES[p]).join(' and ') || 'the providers';

export function stepLabel(step: SetupStep, setup: WorkerSetup): string {
  switch (step) {
    case 'connect':
      return 'Connect to ' + setup.target;
    case 'install':
      return 'Install Mainframe on the server';
    case 'pair':
      return `Pair ${setupName(setup)} with this Mac`;
    case 'register':
      return `Add ${setupName(setup)} to ${setup.project?.name}`;
    case 'start':
      return 'Start your private workspace';
    case 'providers':
      return 'Install ' + providerNames(setup.providers);
    case 'signin':
      return 'Sign in to ' + providerNames(setup.providers);
    case 'check':
      return 'Check that the worker responds';
  }
}

/** What is going on, under the title of the setup. */
export function setupSummary(setup: WorkerSetup): string {
  if (setup.target) return 'This can take a few minutes. You can close this and finish later.';
  const project = setup.project?.name;
  return setup.done.includes('register')
    ? `It’s in ${project}. What’s left is to check that it answers.`
    : `Adding it to ${project}.`;
}

const FALLBACK: Record<SetupStep, string> = {
  connect: 'Couldn’t connect. Check your SSH login and retry.',
  install: 'Couldn’t install Mainframe on the server.',
  pair: 'Couldn’t finish pairing. Check your keychain and free disk space, then retry.',
  register: '',
  start: 'Couldn’t start your workspace on the server.',
  providers: 'Couldn’t install the providers on this worker.',
  signin: 'Couldn’t check the providers on this worker.',
  check: 'The worker didn’t respond.',
};

const REGISTER: Record<WorkerFailure, string> = {
  denied: 'You no longer have permission to add workers to this project.',
  changed: 'A worker with this ID was already added, or the project changed. Check the ID and retry.',
  rejected: 'Mainframe Cloud didn’t accept this worker. Check the name and ID.',
  uncertain: 'Couldn’t confirm that the worker was added. Retry to finish it. It can’t be added twice.',
};

const TOO_MANY = 'This project has as many workers as it can have. Remove one before you add another.';

/** Cloud names the limit and the way out of it, which none of the texts above can. */
const reachedLimit = (error: unknown): error is CloudError => error instanceof CloudError && error.status === 413;

export function stepError(step: SetupStep, error: unknown): string {
  if (error instanceof SetupError) return error.message;
  if (error instanceof CloudError && error.code === 'worker_limit') return TOO_MANY;
  if (step === 'register' && reachedLimit(error)) return error.message;
  return step === 'register' ? REGISTER[workerFailure(error)] : nativeMessage(error, FALLBACK[step]);
}
