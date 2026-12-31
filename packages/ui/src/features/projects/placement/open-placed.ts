/**
 * Opening a private bot's conversation where it lives (D57, J29). A started
 * conversation stays on its worker; an empty one follows the person's choice.
 * Nothing falls back to another worker, and nothing is copied.
 */
import { workerInSentence } from '@/lib/daemon/local-target';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { Chat, NewProjectBot, ProjectBot } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { openSessionOn } from '@/lib/session-nav';
import { useOpening } from '@/features/sessions/navigation-turn';
import { finishArchive } from '@/features/sessions/sidebar/undo-archive';
import { peekRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { askWorkerProject, bindSharedCopy, boundProject, forgetBoundProject, isLinked } from './choose-project';
import {
  ASSISTANT,
  LOCAL_WORKER,
  addRemoteBot,
  coordinatorSlot,
  coordinatorWorker,
  forgetOpened,
  pinConversation,
  preferredWorker,
  recordOpened,
  usePlacement,
  type Origin,
  type Placed,
  type RemoteBot,
} from './placement-store';
import { WorkerUnavailable, conversationStarted, workerApi } from './worker-client';

/** Does nothing once `isCurrent` says the person has picked something else. */
export type SwitchToWorker = (workerId: string, isCurrent?: () => boolean) => Promise<void>;

export interface Destination {
  workerId: string;
  projectId: string;
  /** The coordinator when absent. */
  botId?: string;
  adapterId?: string;
}

export const inProject = (chat: Chat, projectId: string) =>
  projectId === NO_PROJECT ? chat.noProject : chat.projectId === projectId;

export const isPaired = (workerId: string) =>
  workerId === LOCAL_WORKER || peekRemoteDaemons().some((m) => m.id === workerId);

/** Checked on the worker before switching to it, and again on the worker after. */
export async function openOnWorker(
  dest: Destination,
  switchToWorker: SwitchToWorker,
  isCurrent?: () => boolean,
): Promise<Placed> {
  const superseded = () => {
    if (isCurrent?.() === false) throw new Error('Something else was opened.');
  };
  const api = await workerApi(dest.workerId);
  const { bots } = await api.directory(dest.projectId);
  const bot = bots.find((b) => (dest.botId ? b.id === dest.botId : b.coordinator));
  if (!bot) throw new Error(`This bot is no longer on ${workerInSentence(api.label)}.`);
  if (bot.chatId) await finishArchive(dest.workerId, bot.chatId);
  superseded();
  const opened = await api.open(dest.projectId, bot.id, bot.adapterId ?? dest.adapterId);
  superseded();
  useOpening.setState({ session: { workerId: dest.workerId, projectId: dest.projectId, chatId: opened.id } });
  if (getActiveDaemon().id !== dest.workerId) await switchToWorker(dest.workerId, isCurrent);
  superseded();
  if (getActiveDaemon().id !== dest.workerId)
    throw new WorkerUnavailable(`Couldn’t switch to ${workerInSentence(api.label)}.`);
  const chat = await (await workerApi(dest.workerId)).chat(opened.id);
  if (chat.id !== opened.id || !inProject(chat, dest.projectId))
    throw new Error(`${api.label} didn’t confirm this chat. Nothing was opened.`);
  superseded();
  const shown = await openSessionOn(dest.workerId, chat.id, isCurrent);
  superseded();
  if (!shown) throw new Error('Try opening the chat again.');
  return { workerId: dest.workerId, projectId: dest.projectId, chatId: chat.id };
}

/** The confirmed project on `workerId` for `origin`, rechecked there; asks when there is none. */
export async function workerProject(workerId: string, origin: Origin, originName: string, coordinator = false) {
  if (origin.projectId === NO_PROJECT) return NO_PROJECT;
  const bound = boundProject(workerId, origin) ?? bindSharedCopy(workerId, origin);
  if (bound) {
    const projects = await (await workerApi(workerId)).projects();
    if (projects.some((p) => p.id === bound && p.available !== false)) return bound;
    forgetBoundProject(workerId, origin);
  }
  const otherwise = coordinator && !isWorkspace(origin.workerId) ? 'run-here' : 'create';
  return askWorkerProject({ workerId, origin, originName, missing: bound != null, otherwise });
}

export interface HomeArgs {
  /** A project on the active worker, or Home. */
  projectId: string;
  originName: string;
  /** The active worker's own conversation with this coordinator, if any. */
  homeChatId?: string | null;
  adapterId?: string;
  /** The existing path: opens the conversation on the active worker. */
  openHere: () => Promise<void>;
  switchToWorker: SwitchToWorker;
  isCurrent?: () => boolean;
}

async function goTo(placed: Placed, slot: string, args: HomeArgs) {
  if (placed.workerId === getActiveDaemon().id) return args.openHere();
  const dest = { workerId: placed.workerId, projectId: placed.projectId, adapterId: args.adapterId };
  pinConversation(slot, await openOnWorker(dest, args.switchToWorker, args.isCurrent));
}

async function chatOn(workerId: string, chatId: string): Promise<Chat | undefined> {
  try {
    return await (await workerApi(workerId)).chat(chatId);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return undefined;
    if (error instanceof WorkerUnavailable)
      throw new WorkerUnavailable(`${error.message} Your chat may have started there, so nothing opened.`);
    throw error;
  }
}

/** A conversation opened on another worker earlier: once it has a message, it stays there. */
async function startedElsewhere(slot: string, args: HomeArgs): Promise<boolean> {
  const opened = usePlacement.getState().opened[slot];
  if (!opened || opened.workerId === getActiveDaemon().id) return false;
  if (!isPaired(opened.workerId)) {
    throw new WorkerUnavailable('Pair the original worker again to check where this chat started.');
  }
  const chat = await chatOn(opened.workerId, opened.chatId);
  if (!chat || !conversationStarted(chat)) {
    if (!chat) forgetOpened(slot);
    return false;
  }
  pinConversation(slot, opened);
  await goTo(opened, slot, args);
  return true;
}

async function startedHere(slot: string, origin: Origin, args: HomeArgs): Promise<boolean> {
  const chat = args.homeChatId ? await chatOn(origin.workerId, args.homeChatId) : undefined;
  if (!chat || !conversationStarted(chat)) return false;
  pinConversation(slot, { ...origin, chatId: chat.id });
  await args.openHere();
  return true;
}

/** The coordinator of a project, or the personal assistant for Home. */
export async function openHome(args: HomeArgs): Promise<void> {
  const origin = { workerId: getActiveDaemon().id, projectId: args.projectId };
  const myWork = args.projectId === NO_PROJECT;
  const slot = myWork ? ASSISTANT : coordinatorSlot(origin);
  const placement = usePlacement.getState();
  const pin = placement.pins[slot];
  if (pin) return goTo(pin, slot, args);
  if (await startedElsewhere(slot, args)) return;
  const workerId = preferredWorker(placement, myWork ? undefined : origin);
  if (workerId === origin.workerId) return args.openHere();
  if (!isPaired(workerId))
    throw new WorkerUnavailable('The selected worker is no longer paired. Choose another in Account and workers.');
  if (await startedHere(slot, origin, args)) return;
  const projectId = myWork ? NO_PROJECT : await workerProject(workerId, origin, args.originName, true);
  if (!projectId) {
    const choseHere = preferredWorker(usePlacement.getState(), origin) === origin.workerId;
    return choseHere ? args.openHere() : undefined;
  }
  const dest = { workerId, projectId, adapterId: args.adapterId };
  recordOpened(slot, await openOnWorker(dest, args.switchToWorker, args.isCurrent));
}

/** The worker `openHome` would open a project's coordinator on. Opens and remembers nothing. */
export async function coordinatorHome(origin: Origin, homeChatId?: string | null): Promise<string> {
  const placement = usePlacement.getState();
  const slot = coordinatorSlot(origin);
  const opened = placement.opened[slot];
  const startedOn = async (workerId: string, chatId?: string | null) => {
    const chat = chatId ? await chatOn(workerId, chatId) : undefined;
    return !!chat && conversationStarted(chat);
  };
  if (!placement.pins[slot] && opened && (await startedOn(opened.workerId, opened.chatId))) return opened.workerId;
  const chosen = coordinatorWorker(placement, origin);
  if (placement.pins[slot] || chosen === origin.workerId) return chosen;
  return (await startedOn(origin.workerId, homeChatId)) ? origin.workerId : chosen;
}

export async function openRemoteBot(
  bot: RemoteBot,
  origin: Origin,
  switchToWorker: SwitchToWorker,
  isCurrent?: () => boolean,
): Promise<Placed> {
  if (!isLinked(bot, origin))
    throw new WorkerUnavailable('This project link changed. Confirm the project on that worker again.');
  const dest = { workerId: bot.workerId, projectId: bot.projectId, botId: bot.botId };
  return openOnWorker(dest, switchToWorker, isCurrent);
}

/** A private specialist on another worker: its definition goes there, and only a reference stays here. */
export async function createOnWorker(
  workerId: string,
  origin: Origin,
  originName: string,
  input: NewProjectBot,
): Promise<ProjectBot | undefined> {
  const projectId = await workerProject(workerId, origin, originName);
  if (!projectId) return;
  const bot = await (await workerApi(workerId)).create(projectId, input);
  if (projectId !== NO_PROJECT)
    addRemoteBot(origin, { workerId, projectId, botId: bot.id, name: bot.name, face: bot.face });
  return bot;
}
