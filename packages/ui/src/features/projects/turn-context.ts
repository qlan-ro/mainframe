import { directBot, isSharedConversation, useDirectory } from './bot-listings';
import { fitTurnContext, NotSentError, turnContextBytes, utf8Bytes } from '@qlan-ro/mainframe-client-core';
import { createCloudKnowledgeApi } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { TURN_CONTEXT_MAX_BYTES, type Chat, type ProjectContext, type TurnContext } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { notesOwner, useCloudAccount } from '../cloud/account';
import { readGlobalMemory } from '../my-work/my-work-storage';
import { knownRemoteBots } from './placement/mac-bots';
import { isPaired } from './placement/open-placed';
import type { Origin } from './placement/placement-store';
import { workerLabel } from './placement/worker-client';
import { memoryKey } from './PrivateMemory';
import { tellShortened } from './context-shortened';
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

/** This person's own notes after everyone's, as many as fit. */
function withOwnNotes(context: TurnContext, notes: readonly string[]): TurnContext {
  const { projectKnowledge = [] } = context;
  let room = TURN_CONTEXT_MAX_BYTES - turnContextBytes(context);
  const kept = notes.filter((note) => (room -= utf8Bytes(note)) >= 0);
  return kept.length ? { ...context, projectKnowledge: [...projectKnowledge, ...kept] } : context;
}

/** The context within the prompt's limit. Says once per place what is sent only in part. */
function fitted(known: TurnContext, place: (string | null)[]): TurnContext {
  const { context, shortened } = fitTurnContext(known);
  tellShortened(JSON.stringify([notesOwner(), ...place]), shortened);
  return context;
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
  const known = fitted(current, [asking.projectId, 'question']);
  return withOwnNotes(known, readLocalKnowledge(asking.projectId));
}

/** Whom a coordinator can propose on this person's other workers. A project worker never learns of their own bots. */
function remoteSpecialists(chatId: string, origin: Origin): Pick<TurnContext, 'remoteSpecialists'> {
  const coordinator = directBot(useDirectory.getState().entries, chatId)?.coordinator;
  const bots = coordinator && !isWorkspace(origin.workerId) ? knownRemoteBots(origin) : undefined;
  if (!bots) return {};
  const specialists = bots
    .filter((bot) => isPaired(bot.workerId))
    .map(({ workerId, projectId, botId, name }) => ({
      workerId,
      workerName: workerLabel(workerId),
      projectId,
      botId,
      name,
    }));
  return { remoteSpecialists: specialists };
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
  const context = {
    ...withOwnNotes(fitted(known, [project ?? null]), project ? readLocalKnowledge(project) : []),
    ...(project && remoteSpecialists(chatId, { workerId, projectId: project })),
  };
  return Object.keys(context).length ? context : undefined;
}
