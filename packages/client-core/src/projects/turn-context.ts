/** What a turn or a question to a bot carries of a shared project, on the desktop and on the phone. */
import type { Chat, ProjectContext } from '@qlan-ro/mainframe-types';
import type { CloudProject, CloudTransport } from '../api/cloud';
import { createCloudKnowledgeApi } from '../api/cloud-knowledge';
import { ApiRequestError } from '../api/http';
import { NotSentError } from '../not-sent-error';
import type { ContextPart } from '../turn-context-budget';

export type TurnTarget = Pick<
  Chat,
  'id' | 'projectId' | 'noProject' | 'temporary' | 'automationRunId' | 'delegation' | 'askedByChatId'
>;

export interface SharedAccess {
  account: { transport: CloudTransport; signal: AbortSignal };
  project: Pick<CloudProject, 'id' | 'membershipId'>;
}

/** Whether the person's own turns in this chat carry any context. */
export const carriesContext = (chat: TurnTarget) => !chat.automationRunId && !chat.delegation && !chat.temporary;

type Placed = Pick<Chat, 'projectId' | 'noProject'>;

/** The project whose rules a turn follows. A bot without a project follows the one it was asked in, which `read` finds. */
export async function projectFollowed(
  chat: TurnTarget,
  read: (chatId: string) => Promise<Placed>,
): Promise<string | undefined> {
  if (!chat.noProject) return chat.projectId;
  if (!chat.askedByChatId) return;
  const asking = await read(chat.askedByChatId).catch((error: unknown) => {
    if (error instanceof ApiRequestError && error.status === 404) return undefined;
    throw new NotSentError('Couldn’t read the session that asked. Reconnect and try again.');
  });
  return asking?.noProject ? undefined : asking?.projectId;
}

/**
 * The project's current instructions and knowledge. The instructions are there even when the team has none, so the
 * worker's own don't apply. `access` is null for a project that isn't shared and undefined while Cloud hasn't said.
 */
export async function readSharedRules(access: () => SharedAccess | null | undefined): Promise<ProjectContext> {
  const before = access();
  if (before === undefined) throw new NotSentError('Wait for Mainframe Cloud to check project access, then try again.');
  if (!before) return {};
  const { account, project } = before;
  const knowledge = await createCloudKnowledgeApi(account.transport, project.id)
    .get()
    .catch(() => {
      throw new NotSentError('Couldn’t load the project instructions. Reconnect and try again.');
    });
  const now = access();
  if (now?.account !== account || now.project.membershipId !== project.membershipId || account.signal.aborted)
    throw new NotSentError('Project access changed. Reopen the session before sending.');
  return {
    projectInstructions: knowledge.instructions,
    ...(knowledge.entries.length && { projectKnowledge: knowledge.entries.map((row) => row.text) }),
  };
}

const NAMES: Record<ContextPart, string> = {
  projectInstructions: 'project instructions',
  projectKnowledge: 'project knowledge',
  projectMemory: 'project memory',
  globalMemory: 'Home memory',
};

/** What to tell the person whose messages carry only part of these texts. */
export function shortenedNote(shortened: readonly ContextPart[]): string {
  const names = shortened.map((part) => NAMES[part]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  return `Your messages carry only part of the ${list}. Shorten the text to send all of it.`;
}
