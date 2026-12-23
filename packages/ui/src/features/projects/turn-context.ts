import { directBot, isSharedConversation, useDirectory } from './bot-listings';
import { fitTurnContext, NotSentError, turnContextBytes, utf8Bytes } from '@qlan-ro/mainframe-client-core';
import { carriesContext, readSharedRules, type TurnTarget } from '@qlan-ro/mainframe-client-core/projects/turn-context';
import { TURN_CONTEXT_MAX_BYTES, type ProjectContext, type TurnContext } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { notesOwner, useCloudAccount } from '../cloud/account';
import { readGlobalMemory } from '../my-work/my-work-storage';
import { originKey, usePlacement, type Origin } from './placement/placement-store';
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

/** The phone's transcript page isn't signed in: the app around it reads the rules. */
export function setRulesSource(source: RulesSource) {
  currentRules = source;
}

/** What a question to a bot takes along, from the project it is asked in or, failing that, the bot's own copy. */
export async function questionContext(asking: Origin, bot?: Origin): Promise<ProjectContext> {
  const workerId = getActiveDaemon().id;
  const current = await currentRules(bot ? [asking, bot] : [asking]);
  if (workerId !== getActiveDaemon().id) throw new NotSentError('The worker changed. Nothing was sent.');
  const known = fitted(current, [asking.projectId, 'question']);
  return withOwnNotes(known, readLocalKnowledge(asking.projectId));
}

/** For the coordinator alone: its worker doesn't know the bots its person placed on another one. */
async function botsElsewhere(chatId: string, origin: Origin): Promise<string[]> {
  if (isWorkspace(origin.workerId) || !directBot(useDirectory.getState().entries, chatId)?.coordinator) return [];
  const bots = usePlacement.getState().remoteBots[originKey(origin)] ?? [];
  if (!bots.length) return [];
  // Loaded here because it brings in the app's worker switcher, which needs a window.
  const { workerLabel } = await import('./placement/worker-client');
  const places = bots.map(({ name, workerId }) => `${name} on ${workerLabel(workerId)}`).join(', ');
  return [`Private bots on other workers, which only the user can ask, here with @: ${places}.`];
}

export async function getTurnContext(chatId: string, chat?: TurnTarget | null): Promise<TurnContext | undefined> {
  if (!chat || chat.id !== chatId || !carriesContext(chat)) return;
  const workerId = getActiveDaemon().id;
  const account = useCloudAccount.getState().account;
  if (isSharedConversation(chatId)) return;
  const project = chat.noProject ? undefined : chat.projectId;
  const rules = project ? await currentRules([{ workerId, projectId: project }]) : {};
  const elsewhere = project ? await botsElsewhere(chatId, { workerId, projectId: project }) : [];
  if (workerId !== getActiveDaemon().id || account !== useCloudAccount.getState().account)
    throw new NotSentError('The account or worker changed. Reopen the session before sending.');
  const known = isWorkspace(workerId) ? rules : { ...rules, ...personal(notesOwner(), project) };
  const notes = project ? [...readLocalKnowledge(project), ...elsewhere] : [];
  const context = withOwnNotes(fitted(known, [project ?? null]), notes);
  return Object.keys(context).length ? context : undefined;
}
