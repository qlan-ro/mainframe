import type { Chat, Project } from '@qlan-ro/mainframe-types';
import {
  regularThreadItemsToSessionItems,
  type SessionCustom,
  type SessionItem,
  type ThreadListEntry,
} from './view-model/chat-to-thread-custom';

type ProjectFolder = Pick<Project, 'id' | 'path'>;
type SessionPlace = Pick<Chat, 'projectId' | 'worktreePath' | 'boundProjectPath'>;

/** The folder a session runs in. */
export function sessionFolder(session: SessionPlace, projects: readonly ProjectFolder[]): string | undefined {
  const { projectId, worktreePath, boundProjectPath } = session;
  return worktreePath ?? boundProjectPath ?? projects.find(({ id }) => id === projectId)?.path;
}

/** Whether its agent or its side chat is in the middle of something there. One that waits still counts on the files. */
const usesItsFolder = (custom: SessionCustom): boolean =>
  !!(custom.isRunning || custom.sideChatRunning || custom.sideChatWaiting) ||
  custom.displayStatus === 'working' ||
  custom.displayStatus === 'waiting';

/** A project's sessions on this worker, with the delegated tasks and automation runs that no list shows. */
export function projectSessions(entries: readonly ThreadListEntry[], projectId: string): SessionItem[] {
  return regularThreadItemsToSessionItems(entries).filter(
    ({ custom }) => custom.projectId === projectId && !custom.moved,
  );
}

/** Those a change to the folder's files would reach now. While the folder is not known, each one that works. */
export function workingIn(sessions: SessionItem[], folder: string | undefined, projects: readonly ProjectFolder[]) {
  return sessions.filter(
    ({ custom }) => usesItsFolder(custom) && (!folder || sessionFolder(custom, projects) === folder),
  );
}
