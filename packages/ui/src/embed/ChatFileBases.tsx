import { useEffect } from 'react';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { useProjects } from '@/features/sessions/use-projects';
import { useActiveBasesStore } from '@/store/active-bases-store';

/** Tells the transcript's file links which directory the open chat works in. */
export function ChatFileBases() {
  const chat = useChatExtrasSelector((extras) => extras?.state.chatConfig);
  const { projects } = useProjects();
  const worktreePath = chat?.worktreePath ?? chat?.scratchPath;
  const projectPath = chat?.boundProjectPath ?? projects.find((project) => project.id === chat?.projectId)?.path;
  useEffect(
    () => useActiveBasesStore.getState().setActiveBases({ worktreePath, projectPath }, null),
    [worktreePath, projectPath],
  );
  return null;
}
