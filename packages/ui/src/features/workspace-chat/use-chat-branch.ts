import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useProjectBranch } from '@/features/chat/composer/strips/project-branches';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';

/** The branch a chat works on: its own, else the one its project's folder is on. */
export function useChatBranch(
  chat: Pick<SessionCustom, 'branchName' | 'worktreePath' | 'projectId'> | null | undefined,
): string | undefined {
  const own = chat?.branchName ?? undefined;
  const inFolder = chat && own === undefined && !chat.worktreePath ? (chat.projectId ?? null) : null;
  const { branch } = useProjectBranch(useDaemonPort(), inFolder);
  return own ?? branch ?? undefined;
}
