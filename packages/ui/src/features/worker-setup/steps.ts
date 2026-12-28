import type { WorkerProvider } from '@qlan-ro/mainframe-types';
import { createCloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { getHost } from '@/lib/host';
import { cloudOrigin, useCloudAccount } from '../cloud/account';
import {
  isPersonalSsh,
  native,
  pairWorker,
  personalId,
  personalWorkerUrl,
  startPersonal,
} from '../daemon/personal-worker';
import { reloadRemoteDaemons } from '../daemon/use-daemon-registry';
import { installWorkerProvider, providerError, workerProviders } from '../daemon/worker-providers';
import { installedAdapters } from '../project-workers/installed-adapters';
import { obtain, release, workspaceOrigin } from '../project-workers/workspace-access';
import { providerNames, SetupError } from './step-text';
import { setupName, type SetupProject, type SetupStep, type WorkerSetup } from './setups';

/** What a finished step adds to the setup, or the providers that still need sign-in. */
export type StepResult = Partial<WorkerSetup> | { waitingFor: WorkerProvider[] };
type Run = (setup: WorkerSetup) => Promise<StepResult>;

function workerId({ workerId }: WorkerSetup) {
  if (!workerId) throw new SetupError('This setup is incomplete. Discard it and add the worker again.');
  return workerId;
}
export const workerRef = (setup: WorkerSetup) => ({ id: personalId(workerId(setup)), host: setup.target ?? '' });

/** Asks Cloud again, because the owner can change while a setup waits. */
export async function ownedProject({ id, membershipId, accountId }: SetupProject) {
  const { account } = useCloudAccount.getState();
  if (account?.profile.id !== accountId)
    throw new SetupError('Sign in to Mainframe Cloud with the account that started this setup, then retry.');
  const live = await account.api.project(id);
  if (live.membershipId !== membershipId || live.role !== 'owner')
    throw new SetupError('Only the project’s owner can add workers, and your role changed.');
  return { account, project: live, api: createCloudWorkersApi(account.transport, id) };
}

const connect: Run = async ({ target = '', name, project, publicId }) => {
  const paired = await getHost().daemons.list();
  if (!project && paired.some((d) => isPersonalSsh(d.id) && d.host === target))
    throw new SetupError('This worker is already paired. Choose it in Account and workers.');
  const checked = await native().checkServer(target, name || undefined, project && publicId);
  return { workerId: checked.workerId, name: checked.label };
};

const install: Run = async (setup) => {
  await native().install(workerId(setup));
  return {};
};

const pair: Run = async (setup) => {
  await pairWorker(await startPersonal(workerId(setup)), setup.target ?? '');
  await reloadRemoteDaemons();
  return {};
};

const register: Run = async ({ project, name, publicId = '', projectWide, requestId }) => {
  const { api } = await ownedProject(project!);
  const { id, workspaceId } = await api.register({ name, publicId, projectWide, requestId });
  if (!workspaceId) throw new SetupError('The worker was added without a workspace for you. Retry.');
  return { cloudWorker: { id, workspaceId } };
};

const start: Run = async (setup) => {
  const { id, workspaceId } = setup.cloudWorker!;
  return native().startWorkspace(workerId(setup), {
    projectId: setup.project!.id,
    workerId: id,
    workspaceId,
    cloudUrl: cloudOrigin(),
  });
};

async function installMissing(setup: WorkerSetup, provider: WorkerProvider, others: WorkerProvider[]) {
  try {
    if ((await installWorkerProvider(workerRef(setup), provider)).installed) return;
  } catch (error) {
    const reason = providerError(error, 'Couldn’t install it on this worker.');
    throw new SetupError(`${providerNames([provider])}: ${reason}`, others.length ? provider : undefined);
  }
  throw new SetupError(`${providerNames([provider])} still isn’t installed.`, others.length ? provider : undefined);
}

const providers: Run = async (setup) => {
  const found = await workerProviders(workerRef(setup));
  for (const provider of setup.providers) {
    if (found.some((s) => s.provider === provider && s.installed)) continue;
    await installMissing(
      setup,
      provider,
      setup.providers.filter((p) => p !== provider),
    );
  }
  return {};
};

const signin: Run = async (setup): Promise<StepResult> => {
  const found = await workerProviders(workerRef(setup));
  const ready = (p: WorkerProvider) => found.some((s) => s.provider === p && s.account === 'signed-in');
  const waitingFor = setup.providers.filter((p) => !ready(p));
  return waitingFor.length ? { waitingFor } : {};
};

function requireChosen(installed: { id?: string }[], chosen: WorkerProvider[]) {
  if (!installed.some((a) => chosen.some((p) => p === a.id)))
    throw new SetupError(`The worker responds but can’t find ${providerNames(chosen)}. Retry in a moment.`);
}

async function checkPersonal(setup: WorkerSetup) {
  const { id } = workerRef(setup);
  const token = await getHost().daemons.getToken(id);
  if (!token) throw new SetupError('Pair this worker again to use it.');
  requireChosen(await installedAdapters(await personalWorkerUrl(id), token), setup.providers);
}

async function checkProject(setup: WorkerSetup) {
  const origin = workspaceOrigin(setup.cloudWorker!.workspaceId);
  const { api } = await ownedProject(setup.project!);
  const worker = await api.get(setup.cloudWorker!.id);
  if (worker.retiredAt) throw new SetupError(setupName(setup) + ' was removed from the project. Discard this setup.');
  const ticket = await obtain(api, worker);
  try {
    const installed = await installedAdapters(origin, ticket.ticket).catch(() => {
      const next = setup.gatewayPort
        ? `On ${setup.target}, set up an HTTPS proxy that forwards this address to 127.0.0.1:${setup.gatewayPort}, with WebSocket forwarding. The address’s DNS record has to lead to that server. Then retry.`
        : 'Check that it is running, then retry.';
      throw new SetupError(`${setupName(setup)} didn’t answer. ${next}`, undefined, origin);
    });
    if (setup.target) requireChosen(installed, setup.providers);
  } finally {
    release(api, worker, ticket);
  }
}

const check: Run = async (setup) => {
  await (setup.project ? checkProject(setup) : checkPersonal(setup));
  return {};
};

export const RUN: Record<SetupStep, Run> = { connect, install, pair, register, start, providers, signin, check };
