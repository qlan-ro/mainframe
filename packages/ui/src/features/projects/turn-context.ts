import { directBot, isSharedConversation, useDirectory } from './bot-listings';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { fitTurnContext, NotSentError, turnContextBytes, utf8Bytes } from '@qlan-ro/mainframe-client-core';
import {
  carriesContext,
  projectFollowed,
  readSharedRules,
  type TurnTarget,
} from '@qlan-ro/mainframe-client-core/projects/turn-context';
import { TURN_CONTEXT_MAX_BYTES, type ProjectContext, type TurnContext } from '@qlan-ro/mainframe-types';
import { getChat } from '@/lib/api/chats';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { notesOwner, useCloudAccount } from '../cloud/account';
import { readGlobalMemory } from '../my-work/my-work-storage';
import type { Origin } from './placement/placement-store';
import { memoryKey } from './PrivateMemory';
import { tellShortened } from './context-shortened';
import { readLocalKnowledge } from './knowledge-command';
import { sharedAs } from './shared-copy';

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

type RulesSource = (places: Origin[]) => Promise<ProjectContext>;
let currentRules: RulesSource = (places) => readSharedRules(() => sharedAs(places));
let knowsWorkers = true;

/** The phone's transcript page isn't signed in and knows no other worker: the app around it reads the rules. */
export function setRulesSource(source: RulesSource) {
  currentRules = source;
  knowsWorkers = false;
}

/** The bot's own worker has no copy of the project to read these from. */
function storedRules(asking: Origin, bot?: Origin): ProjectContext {
  if (bot?.projectId !== NO_PROJECT) return {};
  const projectInstructions = useDirectory.getState().entries.get(asking.projectId)?.data?.projectInstructions;
  return projectInstructions ? { projectInstructions } : {};
}

/** What a question to a bot takes along, from the project it is asked in or, failing that, the bot's own copy. */
export async function questionContext(asking: Origin, bot?: Origin): Promise<ProjectContext> {
  const workerId = getActiveDaemon().id;
  const current = await currentRules(bot ? [asking, bot] : [asking]);
  if (workerId !== getActiveDaemon().id) throw new NotSentError('The worker changed. Nothing was sent.');
  const known = fitted({ ...storedRules(asking, bot), ...current }, [asking.projectId, 'question']);
  return withOwnNotes(known, readLocalKnowledge(asking.projectId));
}

/** Whom a coordinator can propose on this person's other workers. A project worker never learns of their own bots. */
async function remoteSpecialists(chatId: string, origin: Origin): Promise<Pick<TurnContext, 'remoteSpecialists'>> {
  const coordinator = knowsWorkers && directBot(useDirectory.getState().entries, chatId)?.coordinator;
  if (!coordinator || isWorkspace(origin.workerId)) return {};
  // Loaded here because they bring in the app's worker switcher, which needs a window.
  const [{ knownRemoteBots }, { isPaired }, { workerLabel }] = await Promise.all([
    import('./placement/mac-bots'),
    import('./placement/open-placed'),
    import('./placement/worker-client'),
  ]);
  const bots = knownRemoteBots(origin);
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

export async function getTurnContext(chatId: string, chat?: TurnTarget | null): Promise<TurnContext | undefined> {
  if (!chat || chat.id !== chatId || !carriesContext(chat)) return;
  const workerId = getActiveDaemon().id;
  const account = useCloudAccount.getState().account;
  if (isSharedConversation(chatId)) return;
  const own = chat.noProject ? undefined : chat.projectId;
  const project = await projectFollowed(chat, (id) => getChat(0, id));
  const rules = project ? await currentRules([{ workerId, projectId: project }]) : {};
  const elsewhere = own ? await remoteSpecialists(chatId, { workerId, projectId: own }) : {};
  if (workerId !== getActiveDaemon().id || account !== useCloudAccount.getState().account)
    throw new NotSentError('The account or worker changed. Reopen the session before sending.');
  const known = isWorkspace(workerId) ? rules : { ...rules, ...personal(notesOwner(), own) };
  const context = {
    ...withOwnNotes(fitted(known, [project ?? null]), project ? readLocalKnowledge(project) : []),
    ...elsewhere,
  };
  return Object.keys(context).length ? context : undefined;
}
