import { useEffect, useState } from 'react';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { memberName, type Audience } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import type { Account } from '../cloud/account';

export {
  audienceText,
  nameList,
  readersOf,
  workerMembers,
  type Audience,
} from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';

export type Scope = { account: Account; project: CloudProject };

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
  return memberName(audience.members, membershipId) ?? 'Project member';
}
