import { isSharedConversation } from './bot-listings';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { createCloudKnowledgeApi } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import type { Chat, TurnContext } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useCloudAccount } from '../cloud/account';
import { hasLocalBinding, projectAccess } from '../cloud/workspace';
import { readGlobalMemory } from '../my-work/my-work-storage';
import { memoryKey } from './PrivateMemory';
import { readLocalKnowledge } from './knowledge-command';

type Target = Pick<Chat, 'id' | 'projectId' | 'noProject' | 'temporary' | 'automationRunId' | 'delegation'>;

function personal(accountId: string | null, project?: string) {
  const globalMemory = readGlobalMemory(accountId);
  let projectMemory: string | null | undefined;
  try {
    projectMemory = project && localStorage.getItem(memoryKey(accountId, project));
  } catch {
    projectMemory = undefined;
  }
  return { ...(globalMemory && { globalMemory }), ...(projectMemory && { projectMemory }) };
}

async function currentRules(projectId: string): Promise<TurnContext> {
  const access = projectAccess(projectId);
  if (access === undefined && hasLocalBinding(projectId))
    throw new NotSentError('Wait for Mainframe Cloud to check project access, then try again.');
  if (!access) {
    const rows = readLocalKnowledge(projectId);
    return rows.length ? { projectKnowledge: rows } : {};
  }
  const { account, project } = access;
  const knowledge = await createCloudKnowledgeApi(account.transport, project.id)
    .get()
    .catch(() => {
      throw new NotSentError('Couldn’t load the project instructions. Reconnect and try again.');
    });
  const now = projectAccess(projectId);
  if (now?.account !== account || now.project.membershipId !== project.membershipId || account.signal.aborted)
    throw new NotSentError('Project access changed. Reopen the session before sending.');
  return {
    ...(knowledge.revision > 0 && { projectInstructions: knowledge.instructions }),
    ...(knowledge.entries.length && { projectKnowledge: knowledge.entries.map((row) => row.text) }),
  };
}

export async function getTurnContext(chatId: string, chat?: Target | null): Promise<TurnContext | undefined> {
  if (!chat || chat.id !== chatId || chat.automationRunId || chat.delegation || chat.temporary) return;
  const worker = getActiveDaemon();
  if (worker.kind !== 'local') return;
  const account = useCloudAccount.getState().account;
  if (isSharedConversation(chatId)) return;
  const project = chat.noProject ? undefined : chat.projectId;
  const rules = project ? await currentRules(project) : {};
  if (worker !== getActiveDaemon() || account !== useCloudAccount.getState().account)
    throw new NotSentError('The account or worker changed. Reopen the session before sending.');
  const context = { ...rules, ...personal(account?.profile.id ?? null, project) };
  return Object.keys(context).length ? context : undefined;
}
