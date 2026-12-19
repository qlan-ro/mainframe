import { useMemo } from 'react';
import { createCloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { createPrivateForkApi } from '@qlan-ro/mainframe-client-core/api/private-fork';
import * as http from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { openSessionOn } from '@/lib/session-nav';
import type { Account } from '../cloud/account';
import { useSharedWork } from '../cloud/workspace';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { SharedSessions } from '../shared-sessions';
import { viewer } from './viewer';

type Scope = { localId: string; member: string; project: string; account: Account };

function Connected({ account, localId, member, project }: Scope) {
  const port = useDaemonPort();
  const api = useMemo(() => createCloudSharesApi(account.transport, project), [account, project]);
  const actions = useMemo(() => {
    const worker = getActiveDaemon().id;
    return viewer({ account, api, member, localId, port }, async (frame, requestId) => {
      if (worker !== getActiveDaemon().id) throw new Error('The active worker changed. Reopen this session.');
      const rows = frame.rows.map(({ role, text, complete }) => ({ role, text, complete }));
      const chat = await createPrivateForkApi(http).fork(port, localId, { requestId, title: frame.title, rows });
      if (!account.signal.aborted && worker === getActiveDaemon().id && chat.projectId === localId)
        openSessionOn(worker, chat.id);
    });
  }, [account, api, member, localId, port]);
  return <SharedSessions api={api} membershipId={member} port={actions} />;
}

export function BranchList({ localId }: { localId: string }) {
  const work = useSharedWork(localId);
  if (!work?.project) return null;
  return (
    <Connected
      key={work.project.membershipId}
      localId={localId}
      account={work.account}
      member={work.project.membershipId}
      project={work.project.id}
    />
  );
}
