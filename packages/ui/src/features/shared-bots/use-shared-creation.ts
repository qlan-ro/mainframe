import { useEffect, useRef, useState } from 'react';
import { createCloudBotsApi, type NewSharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { createCloudWorkersApi, type CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { useSharedWork } from '../cloud/workspace';
import { installedHere } from '../daemon/personal-worker';
import { listNames } from '../shared-sessions/types';
import type { Scope } from './audience';
import { refreshSharedBots } from './bots';

type Workers = {
  status: 'loading' | 'ready' | 'error';
  usable: CloudWorker[];
  /** Installed over SSH from this Mac, which starts nothing that could run a shared bot. */
  overSsh: CloudWorker[];
};
const NONE = { usable: [], overSsh: [] };

function useWorkers(scope: Scope | undefined): Workers & { retry: () => void } {
  const [workers, setWorkers] = useState<Workers>({ status: 'loading', ...NONE });
  const [attempt, setAttempt] = useState(0);
  const { account, project } = scope ?? {};
  useEffect(() => {
    if (!account || !project) return;
    let live = true;
    Promise.all([createCloudWorkersApi(account.transport, project.id).list(), installedHere()]).then(
      ([all, installed]) => {
        if (!live) return;
        const running = all.filter((w) => !w.retiredAt && w.workspaceId);
        const viaSsh = (w: CloudWorker) => installed.some((i) => i.cloudWorkerId === w.id);
        const usable = running.filter((w) => !viaSsh(w));
        setWorkers({ status: 'ready', usable, overSsh: running.filter(viaSsh) });
      },
      () => live && setWorkers({ status: 'error', ...NONE }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a poll brings the same project as a new object
  }, [account, project?.id, project?.membershipId, attempt]);
  const retry = () => {
    setWorkers({ status: 'loading', ...NONE });
    setAttempt((n) => n + 1);
  };
  return { ...workers, retry };
}

/** Says why a worker the owner expects isn't offered. */
function overSshReason(workers: readonly CloudWorker[]) {
  if (!workers.length) return;
  const it = workers.length > 1 ? 'them' : 'it';
  return `${listNames(workers.map((w) => w.name))} can’t run shared bots yet, because Mainframe set ${it} up over SSH.`;
}

/** What the project owner needs to create a bot for everyone with access to a project worker. */
export function useSharedCreation(localId: string) {
  const work = useSharedWork(localId);
  // An outage must not turn a bot for everyone into a private one while its form is open.
  const scope = work?.openProject?.role === 'owner' ? { account: work.account, project: work.openProject } : undefined;
  const { status, usable, overSsh, retry } = useWorkers(scope);
  const [picked, pick] = useState<string>();
  const attempt = useRef({ body: '', requestId: '' });
  const worker = usable.find((w) => w.id === picked) ?? usable[0];

  /** Trying the same bot again never creates a second one. */
  async function create(bot: Omit<NewSharedBot, 'workerId' | 'requestId'>) {
    if (!scope || !worker) return;
    const definition = { ...bot, workerId: worker.id };
    const body = JSON.stringify(definition);
    if (attempt.current.body !== body) attempt.current = { body, requestId: crypto.randomUUID() };
    const { requestId } = attempt.current;
    const api = createCloudBotsApi(scope.account.transport, scope.project.id);
    const created = await api.create({ ...definition, requestId });
    void refreshSharedBots(localId);
    return created;
  }

  if (!scope) return;
  return { scope, status, retry, workers: usable, worker, pick, notOffered: overSshReason(overSsh), create };
}
export type SharedCreation = NonNullable<ReturnType<typeof useSharedCreation>>;
