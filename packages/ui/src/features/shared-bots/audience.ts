import { useEffect, useState } from 'react';
import type { CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudWorkersApi, type CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import type { Account } from '../cloud/account';

export type Scope = { account: Account; project: CloudProject };
export type Audience = { members: CloudMember[]; workers: CloudWorker[] };

const NONE: Audience = { members: [], workers: [] };

export function useAudience({ account, project }: Scope, revision?: number) {
  const [audience, setAudience] = useState<Audience>(NONE);
  useEffect(() => {
    let live = true;
    const workers = createCloudWorkersApi(account.transport, project.id);
    void Promise.all([account.api.members(project.id).catch(() => []), workers.list().catch(() => [])]).then(
      ([members, list]) => {
        if (live && !account.signal.aborted) setAudience({ members, workers: list });
      },
    );
    return () => {
      live = false;
      setAudience(NONE);
    };
  }, [account, project.id, project.membershipId, revision]);
  return audience;
}

export function personName(audience: Audience, membershipId: string, mine: string) {
  if (membershipId === mine) return 'You';
  return audience.members.find((m) => m.membershipId === membershipId)?.name ?? 'Project member';
}

export function workerName(audience: Audience, workerId: string) {
  return audience.workers.find((w) => w.id === workerId)?.name ?? 'its project worker';
}

export function audienceText(audience: Audience, workerId: string) {
  const worker = audience.workers.find((w) => w.id === workerId);
  const ids = worker?.grantedMembershipIds;
  const base = `Everyone with access to ${workerName(audience, workerId)}`;
  if (!ids) return base;
  const names = ids.map((id) => audience.members.find((m) => m.membershipId === id)?.name ?? 'Project member');
  return names.length ? `${base}: ${names.join(', ')}` : base;
}
