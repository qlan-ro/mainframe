import type { Chat, Project } from '@qlan-ro/mainframe-types';

type SessionPlace = Pick<Chat, 'projectId' | 'worktreePath' | 'boundProjectPath'>;

/** The folder a session runs in. */
export function sessionFolder(session: SessionPlace, projects: readonly Project[]): string | undefined {
  const { projectId, worktreePath, boundProjectPath } = session;
  return worktreePath ?? boundProjectPath ?? projects.find(({ id }) => id === projectId)?.path;
}

/** Whether its agent is in the middle of something there. One that waits for an answer still counts on the files. */
export const usesItsFolder = ({ isRunning, displayStatus }: Pick<Chat, 'isRunning' | 'displayStatus'>): boolean =>
  isRunning === true || displayStatus === 'working' || displayStatus === 'waiting';
