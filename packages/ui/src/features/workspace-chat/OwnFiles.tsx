/**
 * The worktree and project of the chat a tab shows, so its file links open and
 * copy its own files whatever the conversation's are. A side chat works in its
 * parent's. A task opened by ID can supply its chat metadata directly.
 */
import type { Chat } from '@qlan-ro/mainframe-types';
import { useMemo, type ReactNode } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { findByChatId } from '@/features/chat/orchestration/use-session-items';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { activeLaunchScope } from '@/lib/launch-scope';
import { FilePreviewTree } from '@/features/chat/links/FilePreview';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { ChatFileBasesContext, ChatFileRevealContext } from '@/features/chat/tools/chat-file-bases';
import { useProjects } from '@/features/sessions/use-projects';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { parentOfSideChat } from '@/features/side-chat/side-chat-ids';

export function OwnFiles({ chatId, chat, children }: { chatId: string; chat?: Chat | null; children: ReactNode }) {
  const listed = useAuiState(
    (s) => findByChatId(s.threads.threadItems, parentOfSideChat(chatId) ?? chatId)?.custom as SessionCustom | undefined,
  );
  const custom = listed ?? chat;
  const { projects } = useProjects();
  const worktreePath = custom?.worktreePath;
  const projectPath = custom?.boundProjectPath ?? projects.find((project) => project.id === custom?.projectId)?.path;
  const bases = useMemo(
    () => (worktreePath == null && projectPath == null ? null : { worktreePath, projectPath }),
    [worktreePath, projectPath],
  );
  const scopeKey = activeLaunchScope(custom?.noProject ? undefined : custom?.projectId, worktreePath, projectPath);
  const port = useKnownDaemonPort();
  const daemonId = getActiveDaemon().id;
  const scope = useMemo(() => (scopeKey ? { scopeKey, daemonId } : null), [scopeKey, daemonId]);
  const projectId = custom?.noProject ? undefined : custom?.projectId;
  const tree = useMemo(
    () =>
      projectId && port !== null ? { daemonId, port, projectId, chatId: parentOfSideChat(chatId) ?? chatId } : null,
    [daemonId, port, projectId, chatId],
  );
  return (
    <ChatFileRevealContext.Provider value={scope}>
      <ChatFileBasesContext.Provider value={bases}>
        <FilePreviewTree.Provider value={tree}>{children}</FilePreviewTree.Provider>
      </ChatFileBasesContext.Provider>
    </ChatFileRevealContext.Provider>
  );
}
