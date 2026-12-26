import { useMemo, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { createPrivateForkApi } from '@qlan-ro/mainframe-client-core/api/private-fork';
import * as http from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { openSessionOn } from '@/lib/session-nav';
import { findByChatId } from '../chat/orchestration/use-session-items';
import { relayDevice } from '../cloud/relay-device';
import { useSharedWork } from '../cloud/workspace';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { memberName, SharedSessionView, type SharedFrame } from '../shared-sessions';
import { links } from './links';
import { stopFollowing, type FollowedShare } from './navigation';
import { shareScope, type ShareScope } from './scope';
import { sharesApi, useProjectShares } from './shares';
import { shareTransport } from './transport';
import { viewer } from './viewer';

function openFork(chatId: string) {
  stopFollowing();
  void openSessionOn(getActiveDaemon().id, chatId);
}

/** Saves a fork in the project's local copy and opens it, unless the person has moved to another worker since. */
function forkSaver(scope: ShareScope, shareId: string, port: number) {
  const worker = getActiveDaemon().id;
  return async ({ title, rows }: SharedFrame, requestId: string) => {
    if (worker !== getActiveDaemon().id) throw new Error('The active worker changed. Reopen this session.');
    const input = { requestId, title, rows: rows.map(({ role, text, complete }) => ({ role, text, complete })) };
    const chat = await createPrivateForkApi(http).fork(port, scope.localId, input);
    links('forks', scope).set(shareId, chat.id);
    if (!scope.account.signal.aborted && worker === getActiveDaemon().id) openFork(chat.id);
  };
}

function Followed({ scope: initial, share }: FollowedShare & { scope: ShareScope }) {
  // Losing the project must not take down the view that says so.
  const [scope] = useState(initial);
  const port = useDaemonPort();
  const name = memberName(useProjectShares(scope).members, share.ownerId);
  const [owner, setOwner] = useState(name);
  if (name && name !== owner) setOwner(name);
  const follow = useMemo(() => {
    const { account, localId, member } = scope;
    const link = { api: sharesApi(scope), transport: shareTransport(account), trust: relayDevice.trust };
    return viewer({ account, localId, member, ...link }, forkSaver(scope, share.id, port));
  }, [scope, share.id, port]);
  const fork = useAuiState((s) => {
    const chatId = links('forks', scope).get(share.id);
    const item = chatId ? findByChatId(s.threads.threadItems, chatId) : undefined;
    return item?.status === 'regular' ? chatId : undefined;
  });
  return (
    <SharedSessionView
      port={follow}
      share={share}
      projectId={scope.localId}
      owner={owner}
      onOpenFork={fork ? () => openFork(fork) : undefined}
    />
  );
}

/** A teammate's session in the main column. Mount it while `useFollowedShare` holds one. */
export function SharedSessionPane({ localId, share }: FollowedShare) {
  const scope = shareScope(localId, useSharedWork(localId));
  const [seen, setSeen] = useState(scope);
  if (scope && !seen) setSeen(scope);
  return seen ? <Followed key={share.id} localId={localId} scope={seen} share={share} /> : null;
}
