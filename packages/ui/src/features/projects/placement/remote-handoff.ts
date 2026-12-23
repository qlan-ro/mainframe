/**
 * A coordinator's proposal for a specialist on another of this person's
 * workers. Workers don't talk to each other: this app records the decision on
 * the coordinator's worker, asks the bot on its own, and reports the chat back.
 * One request ID per proposal, so any number of tries is one question there.
 */
import { workerInSentence } from '@/lib/daemon/local-target';
import type { HandoffElsewhere, HandoffProposal } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@/lib/api/http';
import { ConsultRefused } from '@/features/chat/composer/bot-mentions';
import { questionContext } from '../turn-context';
import { boundProject } from './choose-project';
import type { ConsultLink, HomeRef } from './consult-links';
import type { RemoteBot } from './placement-store';
import { linkConsult, reachConsultHome, type RemoteConsult } from './remote-consult';
import { WorkerUnavailable, workerApi } from './worker-client';

export type RemoteProposal = HandoffProposal & { elsewhere: HandoffElsewhere };

export const isRemoteProposal = (row: HandoffProposal): row is RemoteProposal => !!row.elsewhere;

const requestOf = (row: HandoffProposal) => `handoff:${row.id}`;

const botOf = ({ botId, name, elsewhere }: RemoteProposal): RemoteBot => ({
  workerId: elsewhere.workerId,
  projectId: elsewhere.projectId,
  botId,
  name,
});

/** Another device knows that worker by another ID, or not at all. */
const isKnownHere = (home: HomeRef, { elsewhere }: RemoteProposal) =>
  boundProject(elsewhere.workerId, home) === elsewhere.projectId;

/** A proposal that runs, as this session's question to that bot. */
export function remoteHandoffConsult(home: HomeRef, row: HandoffProposal): RemoteConsult | undefined {
  if (!isRemoteProposal(row) || !isKnownHere(home, row)) return;
  const { botId, name, question, chatId, messageId, elsewhere } = row;
  const { workerId, projectId, homeChatId } = elsewhere;
  if (!chatId || !homeChatId) return;
  const link: ConsultLink = { workerId, projectId, homeChatId, botId, chatId };
  return { botId, name, question, chatId, messageId, link };
}

async function report(home: HomeRef, row: RemoteProposal, remoteHome: string, chatId: string) {
  linkConsult(home, botOf(row), row.question, { remoteHome, chatId });
  const here = await workerApi(home.workerId);
  return here.handoffStarted(home.projectId, row.id, { homeChatId: home.chatId, chatId });
}

/** Everything that can refuse runs before the approval is recorded, so a refused one can still be declined. */
export async function approveRemoteHandoff(home: HomeRef, row: RemoteProposal, messageId?: string) {
  const { name, elsewhere } = row;
  const bot = botOf(row);
  if (!isKnownHere(home, row))
    throw new ConsultRefused(
      `This device isn’t set up to ask ${name} on ${workerInSentence(elsewhere.workerName)}. Approve it on the one you wrote from.`,
    );
  const { api, remoteHome } = await reachConsultHome(home, bot);
  const context = await questionContext(home, bot);
  const here = await workerApi(home.workerId);
  const decision = { homeChatId: home.chatId, messageId, remoteHomeChatId: remoteHome };
  const approved = await here.decideHandoff(home.projectId, row.id, 'approve', decision);
  if (approved.chatId) return approved;
  // The first approval's Home there: with another one the same request would be a different question.
  const homeChatId = approved.elsewhere?.homeChatId ?? remoteHome;
  const { chatId } = await api
    .consult(bot.projectId, bot.botId, { requestId: requestOf(row), homeChatId, question: row.question, ...context })
    .catch((error: unknown) => {
      if (!(error instanceof WorkerUnavailable)) throw error;
      throw new ConsultRefused(`${api.label} didn’t confirm the question. Try again: it won’t be asked twice.`);
    });
  return report(home, row, homeChatId, chatId);
}

/** The run an approved proposal already has on the bot's worker. */
async function runOf({ id, name, elsewhere }: RemoteProposal) {
  const { workerId, workerName, projectId, homeChatId } = elsewhere;
  if (!homeChatId) return;
  try {
    const rows = await (await workerApi(workerId)).consults(projectId, homeChatId);
    return rows.find((row) => row.requestId === `handoff:${id}`)?.chatId;
  } catch (error) {
    if (error instanceof ApiRequestError && [404, 409].includes(error.status)) return;
    if (!(error instanceof WorkerUnavailable)) throw error;
    throw new ConsultRefused(
      `${workerName} is offline and may already have the question for ${name}. Try again when it’s back.`,
    );
  }
}

/** Declines it. One that already runs there is shown instead. */
export async function declineRemoteHandoff(home: HomeRef, row: RemoteProposal) {
  const here = await workerApi(home.workerId);
  const approved = row.status === 'approved';
  const chatId = approved ? await runOf(row) : undefined;
  if (chatId) return report(home, row, row.elsewhere.homeChatId!, chatId);
  return here.decideHandoff(home.projectId, row.id, 'decline', {
    homeChatId: home.chatId,
    ...(approved && { neverStarted: true }),
  });
}
