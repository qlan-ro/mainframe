import { useEffect } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { isDraftArriving } from '@/features/sessions/new-thread/arriving-draft';
import { useColumnGuest } from '@/features/sessions/new-thread/column-guest';
import { useIsNewThreadSwitchPending } from '@/features/sessions/new-thread/new-thread-switch-pending';
import { getDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useNewThreadReady } from '@/features/sessions/runtime/new-thread-ready-store';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { activeLaunchScope } from '@/lib/launch-scope';
import { useLayoutStore } from '@/store/layout';
import { isDraftSessionId } from '@/store/layout-persist';
import { takeBackTerminals } from '@/store/worker-terminals';

/**
 * The scope of the unsent session on screen once its place is settled, else undefined. The bases
 * store is no source for this: just after a session switch it still holds the previous session's.
 */
function useSettledDraftScope(): { draftId: string; projectId?: string; scopeKey: string | null } | undefined {
  const draftId = useAuiState((s): string | null => s.threads.mainThreadId);
  const shownId = useLayoutStore((s) => s.activeSessionId);
  const status = useNewThreadReady((s) => draftId && s.getInitialization(draftId).status);
  const switching = useIsNewThreadSwitchPending();
  const covered = useColumnGuest() !== undefined;
  const { chatId, projectId, worktreePath, projectPath } = useActiveIdentity();
  const scopeKey = activeLaunchScope(projectId, worktreePath, projectPath);
  const settling = switching || status === 'initializing' || status === 'error';
  if (!draftId || !isDraftSessionId(draftId) || draftId !== shownId || chatId !== undefined) return undefined;
  if (settling || covered || (projectId && !scopeKey)) return undefined;
  return { draftId, projectId, scopeKey };
}

/** Shows an unsent session the terminals that wait for its place (`worker-terminals.ts`). */
export function useWaitingTerminals(): void {
  const { draftId, projectId, scopeKey } = useSettledDraftScope() ?? {};
  useEffect(() => {
    if (!draftId || scopeKey === undefined || isDraftArriving()) return;
    // The project may have changed since the render: a setup is put back, or the message goes out.
    if ((getDraftConfig(draftId)?.projectId ?? undefined) === projectId) takeBackTerminals(scopeKey);
  }, [draftId, projectId, scopeKey]);
}
