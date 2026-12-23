import { useAuiState } from '@assistant-ui/react';
import { findByChatId } from '../chat/orchestration/use-session-items';
import { hasLocalBinding, useSharedWork } from '../cloud/workspace';
import { useMoveStatus } from '../session-moves/status';
import { audienceLabel } from '../shared-sessions';
import { openShareDialog } from './navigation';
import { shareScope } from './scope';
import { shareOfChat, useProjectShares } from './shares';

export interface ShareAction {
  /** "Share…", or who can read the session while it is shared. */
  label: string;
  state: { kind: 'ready' } | { kind: 'shared' } | { kind: 'unavailable'; reason: string };
  /** Opens the Share dialog; does nothing while unavailable. */
  run: () => void;
}

/** The local project a chat can be shared from; none for a draft, a temporary chat or one without a project. */
function useShareableProject(chatId: string): string | undefined {
  return useAuiState((s) => {
    const item = findByChatId(s.threads.threadItems, chatId);
    const custom = item?.custom;
    if (item?.status !== 'regular' || !custom || custom.noProject || custom.temporary) return undefined;
    return typeof custom.projectId === 'string' ? custom.projectId : undefined;
  });
}

function unavailable(reason: string): ShareAction {
  return { label: 'Share…', state: { kind: 'unavailable', reason }, run: () => undefined };
}

export function useShareAction(chatId: string): ShareAction {
  const localId = useShareableProject(chatId);
  const scope = shareScope(localId, useSharedWork(localId));
  const moved = useMoveStatus(scope ? chatId : undefined);
  const { shares, members } = useProjectShares(scope);
  if (!scope) {
    const waiting = localId !== undefined && hasLocalBinding(localId);
    return unavailable(
      waiting
        ? 'Reconnect to Mainframe Cloud to share this session.'
        : 'Only sessions in a shared project can be shared.',
    );
  }
  if (moved) return unavailable('This session moved. Share it from where it continues.');
  const share = shareOfChat(shares, scope, chatId);
  return {
    label: share ? `Shared with ${audienceLabel(share, members)}` : 'Share…',
    state: { kind: share ? 'shared' : 'ready' },
    run: () => openShareDialog({ scope, chatId }),
  };
}
