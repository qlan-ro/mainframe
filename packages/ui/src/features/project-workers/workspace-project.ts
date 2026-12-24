import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { createProjectsApi } from '@qlan-ro/mainframe-client-core/api/projects';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { Account } from '../cloud/account';
import { bindLocalProject, boundProject } from '../cloud/workspace';
import { isWorkspace, liveWorkspace } from './workspace-access';
import { confirmWorkerBinding } from '../sessions/run-on/worker-bindings';

type Destination = { account: Account; project: CloudProject };
let active: Destination | undefined;

export function bindWorkspaceProject(localId: string) {
  const id = getActiveDaemon().id;
  if (!isWorkspace(id)) return;
  if (!active || active.project.id !== liveWorkspace(id)?.projectId)
    throw new Error('Reopen the project worker to check access.');
  bindLocalProject(active.account, active.project, localId);
}

export async function enterWorkspace(
  destination: Destination,
  target: DaemonTarget,
  localId: string | undefined,
  change: (t: DaemonTarget) => Promise<void>,
) {
  const origin = getActiveDaemon();
  const { account, project } = destination;
  const signal = AbortSignal.any([account.signal, AbortSignal.timeout(15000)]);
  const request: ClientFetch = (url, init) =>
    fetch(url, { ...(init as RequestInit), signal, redirect: 'error', credentials: 'omit', cache: 'no-store' });
  const api = createProjectsApi(
    createHttpClient({ getBaseUrl: () => target.baseUrl, getToken: () => target.token }, request),
    request,
  );
  const projects = await api.getProjects(0);
  const verify = () => {
    signal.throwIfAborted();
    if (getActiveDaemon() !== origin || liveWorkspace(target.id)?.projectId !== project.id)
      throw new Error('The active worker changed.');
  };
  verify();
  const linked = boundProject(account, project, target.id);
  const own = projects.find((p) => p.id === linked) ?? projects[0];
  const created = !own ? await api.createNamedProject(0, project.name, []) : undefined;
  verify();
  if (created && localId)
    confirmWorkerBinding({ originWorkerId: origin.id, originProjectId: localId, workerId: target.id }, created.id);
  active = destination;
  account.signal.addEventListener(
    'abort',
    () => {
      if (active === destination) active = undefined;
    },
    { once: true },
  );
  await change(target);
  if (created && getActiveDaemon().id === target.id) bindWorkspaceProject(created.id);
  return created?.id ?? own?.id;
}
