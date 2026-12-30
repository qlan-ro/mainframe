import { useAuiState } from '@assistant-ui/react';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { findByChatId } from '../chat/orchestration/use-session-items';
import { useSharedWork } from '../cloud/workspace';
import { SharedSessions } from '../shared-sessions';
import { links } from './links';
import { followShare, openShareDialog } from './navigation';
import { shareScope, type ShareScope } from './scope';
import { refreshShares, useProjectShares } from './shares';

function Connected({ scope }: { scope: ShareScope }) {
  const { status, shares, members } = useProjectShares(scope);
  const threads = useAuiState((s) => s.threads.threadItems);
  const chatOf = (share: CloudShare) => links('shares', scope).from(share.id);
  return (
    <SharedSessions
      status={status}
      shares={shares}
      members={members}
      membershipId={scope.member}
      titleOf={(share) => findByChatId(threads, chatOf(share) ?? '')?.title}
      onRetry={() => void refreshShares(scope).catch(() => undefined)}
      onFollow={(share) => followShare({ localId: scope.localId, share })}
      onManage={(share) => {
        const chatId = chatOf(share);
        openShareDialog(chatId ? { scope, chatId } : { scope, share });
      }}
    />
  );
}

export function BranchList({ localId }: { localId: string }) {
  const scope = shareScope(localId, useSharedWork(localId));
  return scope ? <Connected key={scope.member} scope={scope} /> : null;
}
