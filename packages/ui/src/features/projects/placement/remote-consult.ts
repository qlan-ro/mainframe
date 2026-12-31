/**
 * A Home here asking a private specialist on another paired worker (J03, D58).
 * Only the question and the project's rules travel; the consult runs there or not at all.
 */
import { workerInSentence } from '@/lib/daemon/local-target';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { ConsultDraft, HomeConsult } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@/lib/api/http';
import { ConsultRefused } from '@/features/chat/composer/bot-mentions';
import { questionContext } from '../turn-context';
import { isLinked } from './choose-project';
import {
  addConsultLink,
  homeKey,
  linksOf,
  type BuildProvenance,
  type ConsultLink,
  type HomeRef,
} from './consult-links';
import { isPaired } from './open-placed';
import { removeRemoteBot, type RemoteBot } from './placement-store';
import { WorkerUnavailable, workerApi, workerLabel, type WorkerApi } from './worker-client';

export type RemoteConsult = HomeConsult & { link: ConsultLink };

/** Refused because the worker can't be reached now; nothing was sent. */
export class ConsultUnreachable extends ConsultRefused {
  override name = 'ConsultUnreachable';
}

/** The worker running the bot, and the Home there its consults belong to. */
export interface ConsultHome {
  api: WorkerApi;
  remoteHome: string;
}

/** Sends not yet confirmed, by Home, bot and question. In memory only. */
const unconfirmed = new Map<string, { requestId: string; pairing: string; remoteHome: string }>();

async function reach(workerId: string): Promise<WorkerApi> {
  if (!isPaired(workerId)) throw new ConsultRefused('This bot’s worker isn’t paired. Nothing was sent.');
  return refusing(() => workerApi(workerId));
}

async function refusing<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof WorkerUnavailable) throw new ConsultUnreachable(`${error.message} Nothing ran anywhere else.`);
    throw error;
  }
}

async function remoteHomeFor(api: WorkerApi, home: HomeRef, bot: RemoteBot): Promise<string> {
  const origin = { workerId: home.workerId, projectId: home.projectId };
  const isThere = async () =>
    bot.projectId === NO_PROJECT || (await api.projects()).some((p) => p.id === bot.projectId && p.available !== false);
  if (!isLinked(bot, origin) || !(await isThere()))
    throw new ConsultRefused(
      `${bot.name}’s project on ${workerInSentence(api.label)} isn’t linked to this one. Nothing was sent.`,
    );
  const { bots } = await api.directory(bot.projectId);
  const target = bots.find((b) => b.id === bot.botId);
  const coordinator = bots.find((b) => b.coordinator);
  if (!target) removeRemoteBot(origin, bot.workerId, bot.botId);
  if (!target || target.coordinator || target.shared || !coordinator)
    throw new ConsultRefused(`${bot.name} is no longer a private bot on ${workerInSentence(api.label)}. Choose again.`);
  return (await api.open(bot.projectId, coordinator.id)).id;
}

const sendKey = (home: HomeRef, bot: RemoteBot, question: string) =>
  JSON.stringify([homeKey(home), bot.workerId, bot.projectId, bot.botId, question]);

function requestFor(key: string, pairing: string, remoteHome: string): string {
  const sent = unconfirmed.get(key);
  if (sent && (sent.pairing !== pairing || sent.remoteHome !== remoteHome)) {
    unconfirmed.delete(key);
    throw new ConsultRefused('The worker connection changed after an unconfirmed send. Check its sessions first.');
  }
  const requestId = sent?.requestId ?? crypto.randomUUID();
  unconfirmed.set(key, { requestId, pairing, remoteHome });
  return requestId;
}

/** The next send of this question starts a new request instead of retrying the unconfirmed one. */
export function forgetUnconfirmed(home: HomeRef, bot: RemoteBot, question: string): void {
  unconfirmed.delete(sendKey(home, bot, question));
}

/** Checks the pairing, the linked project and the bot on its worker, and opens that worker's Home. */
export async function reachConsultHome(home: HomeRef, bot: RemoteBot): Promise<ConsultHome> {
  if (bot.workerId === home.workerId) throw new ConsultRefused('Choose the bot again.');
  const api = await reach(bot.workerId);
  return { api, remoteHome: await refusing(() => remoteHomeFor(api, home, bot)) };
}

/** Keeps the ids of a consult that runs on `bot`'s worker under the Home here. */
export function linkConsult(
  home: HomeRef,
  bot: RemoteBot,
  question: string,
  { remoteHome, chatId, build }: { remoteHome: string; chatId: string; build?: BuildProvenance },
): RemoteConsult {
  forgetUnconfirmed(home, bot, question);
  const link: ConsultLink = {
    workerId: bot.workerId,
    projectId: bot.projectId,
    homeChatId: remoteHome,
    botId: bot.botId,
    chatId,
  };
  if (build) link.build = build;
  addConsultLink(home, link);
  return { botId: bot.botId, name: bot.name, face: bot.face, question, chatId, link };
}

/** Posts the question and the project's rules; an unconfirmed send is retried with the same request. */
export async function dispatchConsult(
  home: HomeRef,
  bot: RemoteBot,
  question: string,
  { api, remoteHome }: ConsultHome,
  build?: BuildProvenance,
): Promise<RemoteConsult> {
  const context = await questionContext(home, bot);
  const requestId = requestFor(sendKey(home, bot, question), api.pairing, remoteHome);
  const { chatId } = await api
    .consult(bot.projectId, bot.botId, { requestId, homeChatId: remoteHome, question, ...context })
    .catch((error: unknown) => {
      if (!(error instanceof WorkerUnavailable)) throw error;
      throw new ConsultRefused(`${api.label} didn’t confirm the question. Send again: it won’t be asked twice.`);
    });
  return linkConsult(home, bot, question, { remoteHome, chatId, build });
}

export async function sendRemoteConsult(
  home: HomeRef,
  bot: RemoteBot,
  question: string,
  draft?: ConsultDraft,
): Promise<RemoteConsult> {
  const label = workerLabel(bot.workerId);
  if (draft)
    throw new ConsultRefused(`Drafts can’t go to ${workerInSentence(label)} yet. Remove the draft to ask ${bot.name}.`);
  return dispatchConsult(home, bot, question, await reachConsultHome(home, bot));
}

type Listed = { rows: RemoteConsult[]; down?: string };

async function consultsOn({ workerId, projectId, homeChatId }: ConsultLink, links: ConsultLink[]): Promise<Listed> {
  try {
    const rows = await (await workerApi(workerId)).consults(projectId, homeChatId);
    return {
      rows: rows.flatMap((row) => {
        const link = links.find((l) => l.chatId === row.chatId && l.botId === row.botId);
        return link ? [{ ...row, link }] : [];
      }),
    };
  } catch (error) {
    // That Home was replaced or removed there: its consults closed with it.
    if (error instanceof ApiRequestError && [404, 409].includes(error.status)) return { rows: [] };
    return { rows: [], down: workerLabel(workerId) };
  }
}

/** This Home's consults on other workers, and the workers that couldn't say. */
export async function loadRemoteConsults(home: HomeRef) {
  const groups = new Map<string, { head: ConsultLink; links: ConsultLink[] }>();
  for (const link of linksOf(home)) {
    const key = JSON.stringify([link.workerId, link.projectId, link.homeChatId]);
    const group = groups.get(key) ?? { head: link, links: [] };
    groups.set(key, { ...group, links: [...group.links, link] });
  }
  const listed = await Promise.all([...groups.values()].map((g) => consultsOn(g.head, g.links)));
  return {
    rows: listed.flatMap((l) => l.rows),
    unavailable: [...new Set(listed.flatMap((l) => (l.down ? [l.down] : [])))],
  };
}
