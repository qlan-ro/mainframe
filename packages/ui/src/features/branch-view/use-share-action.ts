import { useAuiState } from '@assistant-ui/react';
import { findByChatId } from '../chat/orchestration/use-session-items';
import { useSharedWork } from '../cloud/workspace';
import type { Account } from '../cloud/account';

export interface ShareRequest {
  localId: string;
  chatId: string;
  member: string;
  project: string;
  account: Account;
}

export interface ShareAction {
  label: string;
  state: { kind: 'ready' } | { kind: 'shared' } | { kind: 'unavailable'; reason: string };
  /** Opens the Share dialog; does nothing while unavailable. */
  run: () => void;
}

export const shareRequests = new EventTarget();

/** The local project a chat can be shared from; none for a draft, a temporary chat or one without a project. */
function useShareableProject(chatId: string): string | undefined {
  return useAuiState((s) => {
    const item = findByChatId(s.threads.threadItems, chatId);
    const custom = item?.custom;
    if (item?.status !== 'regular' || !custom || custom.noProject || custom.temporary) return undefined;
    return typeof custom.projectId === 'string' ? custom.projectId : undefined;
  });
}

export function useShareAction(chatId: string): ShareAction {
  const localId = useShareableProject(chatId);
  const work = useSharedWork(localId);
  const label = 'Share…';
  if (!localId || !work?.project)
    return {
      label,
      state: { kind: 'unavailable', reason: 'Only sessions in a shared project can be shared.' },
      run: () => undefined,
    };
  const { membershipId: member, id: project } = work.project;
  const detail: ShareRequest = { localId, chatId, member, project, account: work.account };
  return {
    label,
    state: { kind: 'ready' },
    run: () => shareRequests.dispatchEvent(new CustomEvent('share', { detail })),
  };
}
