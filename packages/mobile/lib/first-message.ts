/** A new session is created with its first message, typed or spoken. */
import type { Chat } from '@qlan-ro/mainframe-types';
import type { SelectedImage } from '../components/chat/Composer';
import { persistDraftConfig } from '../components/chat/composer/config-api';
import { buildProviders, newSessionSettings } from '../components/chat/composer/config-data';
import { useAdaptersStore } from '../store/adapters';
import { useChatsStore } from '../store/chats';
import { isSentAgain, keepUploads, sendAs } from '../store/composer-drafts';
import { useDraftSessionStore, type FirstSession } from '../store/draft-session';
import { useProviderSettingsStore } from '../store/provider-settings';
import { getActiveServerEpoch, useServersStore } from '../store/servers';
import { createSession, findSession } from './acp-session';
import { sendDraftPrompt } from './send-draft-prompt';

interface OpenedSession {
  readonly serverId: string;
  readonly chat: Chat;
  readonly assertActiveServer: () => void;
  readonly isActiveServer: () => boolean;
}

const opening = new Map<string, Promise<OpenedSession>>();

function activeServerGuard() {
  const serverId = useServersStore.getState().activeId;
  if (!serverId) throw new Error('Pairing required');
  const epoch = getActiveServerEpoch();
  const isActiveServer = () => getActiveServerEpoch() === epoch;
  const assertActiveServer = () => {
    if (!isActiveServer()) throw new Error('Active server changed');
  };
  return { serverId, assertActiveServer, isActiveServer };
}

/** The settings on screen, read before anything is awaited. */
function shownSettings() {
  const { config } = useDraftSessionStore.getState();
  const saved = config.adapterId ? useProviderSettingsStore.getState().settings[config.adapterId] : undefined;
  return newSessionSettings(config, buildProviders(useAdaptersStore.getState().adapters), saved);
}

type Target = Omit<FirstSession, 'chatId'>;

/** The daemon titles a chat as it takes the first message. */
const hasStarted = ({ title, claudeSessionId, processState }: Chat) =>
  Boolean(title || claudeSessionId || processState);

/** The session an earlier try left for this draft: for the same message, or for another one while nothing is in it or voice follows it. */
async function earlierSession(draftKey: string, target: Target, assertActiveServer: () => void, voiceChat?: string) {
  const session = useDraftSessionStore.getState().sessions[draftKey];
  if (!session) return undefined;
  const { serverId, projectId, adapterId } = session;
  if (serverId !== target.serverId || projectId !== target.projectId || adapterId !== target.adapterId)
    return undefined;
  const chat = await findSession(session.chatId, assertActiveServer);
  if (!chat || chat.id === voiceChat || isSentAgain(draftKey, chat.id)) return chat;
  return hasStarted(chat) || chat.status === 'archived' ? undefined : chat;
}

async function open(draftKey: string, voiceChat?: string): Promise<OpenedSession> {
  const { projectId } = useDraftSessionStore.getState();
  const settings = shownSettings();
  if (!projectId) throw new Error('Choose a project before sending');
  const guard = activeServerGuard();
  const { serverId, assertActiveServer } = guard;
  const adapterId = settings.adapterId ?? 'claude';
  const target = { serverId, projectId, adapterId };
  const chat =
    (await earlierSession(draftKey, target, assertActiveServer, voiceChat)) ??
    (await createSession(serverId, projectId, adapterId, assertActiveServer));
  assertActiveServer();
  useDraftSessionStore.getState().keepSession(draftKey, { ...target, chatId: chat.id });
  useChatsStore.getState().addChat(chat);
  await persistDraftConfig(chat, settings, assertActiveServer);
  assertActiveServer();
  return { ...guard, chat };
}

/** Creates the session with the settings on screen, or finds the one an earlier try made. Two sends at once share it. */
export function openFirstSession(draftKey: string, voiceChat?: string): Promise<OpenedSession> {
  const running = opening.get(draftKey);
  if (running) return running;
  const started = open(draftKey, voiceChat).finally(() => opening.delete(draftKey));
  opening.set(draftKey, started);
  return started;
}

/** Gives the session to show, unless the worker in use changed while the message went in. */
export async function sendFirstMessage(
  draftKey: string,
  text: string,
  images: SelectedImage[],
  voiceChat?: string,
): Promise<Chat | undefined> {
  const { serverId, chat, assertActiveServer, isActiveServer } = await openFirstSession(draftKey, voiceChat);
  // A retry of the same message keeps its key and uploads: a first prompt that did arrive goes in once.
  const { key, attachmentIds } = sendAs(draftKey, text, chat.id);
  await sendDraftPrompt(serverId, assertActiveServer, chat, text, images, {
    key,
    attachmentIds,
    onUploaded: (ids) => keepUploads(draftKey, key, ids),
  });
  useDraftSessionStore.getState().forget(draftKey);
  return isActiveServer() ? chat : undefined;
}
