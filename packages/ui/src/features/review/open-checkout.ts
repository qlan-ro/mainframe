import { sessionCwd } from '@qlan-ro/mainframe-client-core/sessions/session-cwd';
import type { Chat } from '@qlan-ro/mainframe-types';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useProjectsStore } from '@/store/projects';

/** Whether a chat's agent works in the folder the open session works in. */
export function worksInOpenCheckout(chat: Chat): boolean {
  const { worktreePath, projectPath } = useActiveBasesStore.getState().bases;
  const open = worktreePath ?? projectPath;
  const project = useProjectsStore.getState().projects.find(({ id }) => id === chat.projectId);
  return open !== undefined && sessionCwd(chat, project?.path) === open;
}
