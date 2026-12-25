/** A new session is created with its first message, typed or spoken. */
import type { Chat } from '@qlan-ro/mainframe-types';
import type { SelectedImage } from '../components/chat/Composer';
import { persistDraftConfig } from '../components/chat/composer/config-api';
import { buildProviders, newSessionSettings } from '../components/chat/composer/config-data';
import { useAdaptersStore } from '../store/adapters';
import { useChatsStore } from '../store/chats';
import { keepUploads, sendAs } from '../store/composer-drafts';
import { useDraftSessionStore, type FirstSession } from '../store/draft-session';
import { useProviderSettingsStore } from '../store/provider-settings';
import { getActiveServerEpoch, useServersStore } from '../store/servers';
import { createSession, findSession } from './acp-session';
import { sendDraftPrompt } from './send-draft-prompt';

interface OpenedSession {
  readonly serverId: string;
  readonly chat: Chat;
  readonly assertActiveServer: () => void;
}

const opening = new Map<string, Promise<OpenedSession>>();

function activeServerGuard() {
  const serverId = useServersStore.getState().activeId;
  if (!serverId) throw new Error('Pairing required');
  const epoch = getActiveServerEpoch();
  const assertActiveServer = () => {
    if (getActiveServerEpoch() !== epoch) throw new Error('Active server changed');
  };
  return { serverId, assertActiveServer };
}

/** The settings on screen, read before anything is awaited. */
function shownSettings() {
  const { config } = useDraftSessionStore.getState();
  const saved = config.adapterId ? useProviderSettingsStore.getState().settings[config.adapterId] : undefined;
  return newSessionSettings(config, buildProviders(useAdaptersStore.getState().adapters), saved);
}

type Target = Omit<FirstSession, 'chatId'>;

/** The session an earlier try left for this draft, unless it is for something else now or no longer exists. */
async function earlierSession(draftKey: string, target: Target, assertActiveServer: () => void) {
  const session = useDraftSessionStore.getState().sessions[draftKey];
  if (!session) return undefined;
  const { serverId, projectId, adapterId } = session;
  if (serverId !== target.serverId || projectId !== target.projectId || adapterId !== target.adapterId)
    return undefined;
  return findSession(session.chatId, assertActiveServer);
}

async function open(draftKey: string): Promise<OpenedSession> {
  const { projectId } = useDraftSessionStore.getState();
  const settings = shownSettings();
  if (!projectId) throw new Error('Choose a project before sending');
  const { serverId, assertActiveServer } = activeServerGuard();
  const adapterId = settings.adapterId ?? 'claude';
  const target = { serverId, projectId, adapterId };
  const chat =
    (await earlierSession(draftKey, target, assertActiveServer)) ??
    (await createSession(serverId, projectId, adapterId, assertActiveServer));
  assertActiveServer();
  useDraftSessionStore.getState().keepSession(draftKey, { ...target, chatId: chat.id });
  useChatsStore.getState().addChat(chat);
  await persistDraftConfig(chat, settings, assertActiveServer);
  assertActiveServer();
  return { serverId, chat, assertActiveServer };
}

/** Creates the session with the settings on screen, or finds the one an earlier try made. Two sends at once share it. */
export function openFirstSession(draftKey: string): Promise<OpenedSession> {
  const running = opening.get(draftKey);
  if (running) return running;
  const started = open(draftKey).finally(() => opening.delete(draftKey));
  opening.set(draftKey, started);
  return started;
}

export async function sendFirstMessage(draftKey: string, text: string, images: SelectedImage[]): Promise<Chat> {
  const { serverId, chat, assertActiveServer } = await openFirstSession(draftKey);
  // A retry of the same message keeps its key and uploads: a first prompt that did arrive goes in once.
  const { key, attachmentIds } = sendAs(draftKey, text, chat.id);
  await sendDraftPrompt(serverId, assertActiveServer, chat, text, images, {
    key,
    attachmentIds,
    onUploaded: (ids) => keepUploads(draftKey, key, ids),
  });
  assertActiveServer();
  useDraftSessionStore.getState().forget(draftKey);
  return chat;
}
