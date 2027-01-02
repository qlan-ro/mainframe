import { useAuiState } from '@assistant-ui/react';
import { findByChatId } from '../chat/orchestration/use-session-items';
import { hasLocalBinding } from '../cloud/workspace';
import { useProjectsStore } from '@/store/projects';
import { useMoveStatus } from '../session-moves/status';
import { audienceLabel } from '../shared-sessions';
import { useChatShareStatus } from './chat-status';
import { openShareDialog } from './navigation';
import { shareOfChat, useProjectShares } from './shares';
import { useShareScope } from './use-share-scope';

export interface ShareAction {
  hasReaders?: boolean;
  /** "Share…", or who can read the session while it is shared. */
  label: string;
  state:
    | { kind: 'ready' }
    /** `note` says when this is the last known answer. */
    | { kind: 'shared'; note?: string }
    | { kind: 'unavailable'; reason: string; shared?: boolean };
  /** Opens the Share dialog; does nothing while unavailable. */
  run: () => void;
}

const LAST_KNOWN = 'Mainframe Cloud isn’t answering, so this may have changed.';

/** The local project a chat can be shared from; none for a draft, a temporary chat or one without a project. */
function useShareableProject(chatId: string): string | undefined {
  return useAuiState((s) => {
    const item = findByChatId(s.threads.threadItems, chatId);
    const custom = item?.custom;
    if (item?.status !== 'regular' || !custom || custom.noProject || custom.temporary) return undefined;
    return typeof custom.projectId === 'string' ? custom.projectId : undefined;
  });
}

const unshared = (project?: string) =>
  project ? `Invite someone to ${project} to share this.` : 'Only sessions in a shared project can be shared.';

function unavailable(reason: string, sharedAs?: string): ShareAction {
  const state = { kind: 'unavailable' as const, reason, ...(sharedAs && { shared: true }) };
  return { label: sharedAs ?? 'Share…', state, run: () => undefined };
}

function useSharing(localId: string | undefined, chatId: string) {
  const scope = useShareScope(localId);
  const { shares, members } = useProjectShares(scope);
  const linked = scope !== undefined || (localId !== undefined && hasLocalBinding(localId));
  const { status, failed } = useChatShareStatus(linked ? localId : undefined, chatId);
  const listed = scope && shareOfChat(shares, scope, chatId, status);
  const live = status?.state === 'live' ? status : undefined;
  const audience = listed ?? live?.share;
  // Names come from Cloud, so a choice of people can't be named without it.
  const named = audience && (audience.audience === 'project' || members.length > 0);
  const label = named ? `Shared with ${audienceLabel(audience, members)}` : 'Shared';
  const stale = live !== undefined && (failed || !live.checked);
  return {
    scope,
    linked,
    blocked: status?.state === 'blocked',
    hasReaders: (!!status || failed) && members.some((m) => m.membershipId !== scope?.member),
    failed: failed && !status,
    shared: listed || live ? label : undefined,
    stale,
  };
}

export function useShareAction(chatId: string): ShareAction {
  const localId = useShareableProject(chatId);
  const project = useProjectsStore((s) => s.projects.find(({ id }) => id === localId)?.name);
  const { scope, linked, blocked, failed, shared, stale, hasReaders } = useSharing(localId, chatId);
  const moved = useMoveStatus(scope ? chatId : undefined);
  if (!linked) return unavailable(unshared(project));
  if (!scope)
    return unavailable(
      shared
        ? 'Reconnect to Mainframe Cloud to change who can read it.'
        : 'Reconnect to Mainframe Cloud to share this session.',
      shared,
    );
  if (moved) return unavailable('This session moved. Share it from where it continues.');
  if (blocked) return unavailable('Fork this conversation to share it.');
  if (failed && !shared)
    return { ...unavailable('Its worker isn’t answering. Share it once the worker is back.'), hasReaders };
  const state = shared ? { kind: 'shared' as const, ...(stale && { note: LAST_KNOWN }) } : { kind: 'ready' as const };
  return { hasReaders, label: shared ?? 'Share…', state, run: () => openShareDialog({ scope, chatId }) };
}
