import { useThreadItems } from '../sessions/runtime/use-thread-items';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { findByChatId } from '../chat/orchestration/use-session-items';
import { useSharedWork } from '../cloud/workspace';
import { SharedSessions } from '../shared-sessions';
import { links } from './links';
import { followShare, openShareDialog } from './navigation';
import { shareScope, type ShareScope } from './scope';
import { refreshShares, useProjectShares } from './shares';

function Connected({ scope, ownOnly }: { scope: ShareScope; ownOnly: boolean }) {
  const { status, shares, members, error } = useProjectShares(scope);
  const threads = useThreadItems();
  const listed = ownOnly ? shares.filter((share) => share.ownerId === scope.member) : shares;
  if (ownOnly && status === 'ready' && !listed.length) return null;
  const chatOf = (share: CloudShare) => links('shares', scope).from(share.id);
  return (
    <SharedSessions
      status={status}
      error={error}
      shares={listed}
      members={members}
      membershipId={scope.member}
      titleOf={(share) => findByChatId(threads, chatOf(share) ?? '')?.title}
      onRetry={() => refreshShares(scope)}
      onFollow={(share) => followShare({ localId: scope.localId, share })}
      onManage={(share) => {
        const chatId = chatOf(share);
        if (!chatId || !findByChatId(threads, chatId)) return openShareDialog({ scope, share });
        openShareDialog({ scope, chatId });
      }}
    />
  );
}

export function BranchList({ localId, ownOnly = false }: { localId: string; ownOnly?: boolean }) {
  const scope = shareScope(localId, useSharedWork(localId));
  return scope ? <Connected key={scope.member} scope={scope} ownOnly={ownOnly} /> : null;
}
