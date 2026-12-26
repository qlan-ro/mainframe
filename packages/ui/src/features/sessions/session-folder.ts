import type { Chat, Project } from '@qlan-ro/mainframe-types';

type SessionPlace = Pick<Chat, 'projectId' | 'worktreePath' | 'boundProjectPath'>;

/** The folder a session runs in. */
export function sessionFolder(session: SessionPlace, projects: readonly Project[]): string | undefined {
  const { projectId, worktreePath, boundProjectPath } = session;
  return worktreePath ?? boundProjectPath ?? projects.find(({ id }) => id === projectId)?.path;
}
