import { isSharedConversation } from './bot-listings';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { createCloudKnowledgeApi } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { TURN_CONTEXT_MAX_BYTES, type Chat, type ProjectContext, type TurnContext } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { notesOwner, useCloudAccount } from '../cloud/account';
import { readGlobalMemory } from '../my-work/my-work-storage';
import type { Origin } from './placement/placement-store';
import { memoryKey } from './PrivateMemory';
import { readLocalKnowledge } from './knowledge-command';
import { sharedAs } from './shared-copy';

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

const size = (text = '') => new TextEncoder().encode(text).length;

/** This person's own notes after everyone's, as many as fit. */
function withOwnNotes(context: TurnContext, notes: readonly string[]): TurnContext {
  const { projectKnowledge = [], projectInstructions, projectMemory } = context;
  let room =
    TURN_CONTEXT_MAX_BYTES -
    [projectInstructions, projectMemory, ...projectKnowledge].reduce((sum, t) => sum + size(t), 0);
  const kept = notes.filter((note) => (room -= size(note)) >= 0);
  return kept.length ? { ...context, projectKnowledge: [...projectKnowledge, ...kept] } : context;
}

async function currentRules(places: Origin[]): Promise<ProjectContext> {
  const access = sharedAs(places);
  if (access === undefined) throw new NotSentError('Wait for Mainframe Cloud to check project access, then try again.');
  if (!access) return {};
  const { account, project } = access;
  const knowledge = await createCloudKnowledgeApi(account.transport, project.id)
    .get()
    .catch(() => {
      throw new NotSentError('Couldn’t load the project instructions. Reconnect and try again.');
    });
  const now = sharedAs(places);
  if (now?.account !== account || now.project.membershipId !== project.membershipId || account.signal.aborted)
    throw new NotSentError('Project access changed. Reopen the session before sending.');
  return {
    projectInstructions: knowledge.instructions,
    ...(knowledge.entries.length && { projectKnowledge: knowledge.entries.map((row) => row.text) }),
  };
}

/** What a question to a bot takes along, from the project it is asked in or, failing that, the bot's own copy. */
export async function questionContext(asking: Origin, bot?: Origin): Promise<ProjectContext> {
  const workerId = getActiveDaemon().id;
  const current = await currentRules(bot ? [asking, bot] : [asking]);
  if (workerId !== getActiveDaemon().id) throw new NotSentError('The worker changed. Nothing was sent.');
  return withOwnNotes(current, readLocalKnowledge(asking.projectId));
}

export async function getTurnContext(chatId: string, chat?: Target | null): Promise<TurnContext | undefined> {
  if (!chat || chat.id !== chatId || chat.automationRunId || chat.delegation || chat.temporary) return;
  const workerId = getActiveDaemon().id;
  const account = useCloudAccount.getState().account;
  if (isSharedConversation(chatId)) return;
  const project = chat.noProject ? undefined : chat.projectId;
  const rules = project ? await currentRules([{ workerId, projectId: project }]) : {};
  if (workerId !== getActiveDaemon().id || account !== useCloudAccount.getState().account)
    throw new NotSentError('The account or worker changed. Reopen the session before sending.');
  const known = isWorkspace(workerId) ? rules : { ...rules, ...personal(notesOwner(), project) };
  const context = withOwnNotes(known, project ? readLocalKnowledge(project) : []);
  return Object.keys(context).length ? context : undefined;
}
