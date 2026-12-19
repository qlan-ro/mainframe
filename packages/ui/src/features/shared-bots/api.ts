import { create } from 'zustand';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { ConsultRefused } from '../chat/composer/bot-mentions';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { projectAccess } from '../cloud/workspace';
import { botOrigin } from './endpoint';
import { connectBot } from './gateway';

export type OpenBot = { localId: string; botId: string; sessionId?: string };

export const useOpenBot = create<{ open: OpenBot | null }>(() => ({ open: null }));

export function openSharedSession(localId: string, botId: string, id: string) {
  useOpenBot.setState({ open: { localId, botId, sessionId: id } });
}

export function openDirectConversation(localId: string, botId: string) {
  useOpenBot.setState({ open: { localId, botId } });
}

export function closeSharedBot() {
  useOpenBot.setState({ open: null });
}

function sameAccess(localId: string, membershipId: string) {
  if (projectAccess(localId)?.project.membershipId !== membershipId)
    throw new Error('Project access changed. Review the request again.');
}

export async function sendSharedConsult(localId: string, selected: SharedBot, question: string, requestId: string) {
  const access = projectAccess(localId);
  if (!access) throw new Error('Connect to this project before asking a shared bot.');
  const { account, project } = access;
  const api = createCloudBotsApi(account.transport, project.id);
  const bot = (await api.list()).find((b) => b.id === selected.id && b.projectId === project.id);
  account.signal.throwIfAborted();
  sameAccess(localId, project.membershipId);
  if (!bot) throw new Error('You no longer have access to this shared bot.');
  const changed = () =>
    new ConsultRefused('Worker access changed. Choose the shared bot again to review who can read your question.');
  if (bot.workerId !== selected.workerId || bot.audienceRevision !== selected.audienceRevision) throw changed();
  const link = connectBot(api, bot.id, botOrigin(bot.id));
  try {
    const sent = await link.send({ kind: 'consult', audienceRevision: selected.audienceRevision, requestId, question });
    sameAccess(localId, project.membershipId);
    return sent;
  } catch (error) {
    if (error instanceof CloudError && error.status === 409) throw changed();
    throw error;
  } finally {
    link.close();
  }
}
