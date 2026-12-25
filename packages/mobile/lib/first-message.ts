/** A new session is created with its first message, typed or spoken. */
import type { Chat } from '@qlan-ro/mainframe-types';
import * as Crypto from 'expo-crypto';
import type { SelectedImage } from '../components/chat/Composer';
import { persistDraftConfig } from '../components/chat/composer/config-api';
import { buildProviders, newSessionSettings } from '../components/chat/composer/config-data';
import { useAdaptersStore } from '../store/adapters';
import { useChatsStore } from '../store/chats';
import { useDraftSessionStore } from '../store/draft-session';
import { useProviderSettingsStore } from '../store/provider-settings';
import { getActiveServerEpoch, useServersStore } from '../store/servers';
import { createSession } from './acp-session';
import { firstSessionAttempts, type Attempt, type OpenedSession } from './first-session-attempts';
import { sendDraftPrompt } from './send-draft-prompt';

function attemptFor(draftKey: string): Attempt {
  const attempt = firstSessionAttempts.get(draftKey) ?? {};
  firstSessionAttempts.set(draftKey, attempt);
  return attempt;
}

function activeServerGuard() {
  const serverId = useServersStore.getState().activeId;
  if (!serverId) throw new Error('Pairing required');
  const serverEpoch = getActiveServerEpoch();
  const assertActiveServer = () => {
    if (getActiveServerEpoch() !== serverEpoch) throw new Error('Active server changed');
  };
  return { serverId, serverEpoch, assertActiveServer };
}

/** The settings on screen, read before anything is awaited. */
function shownSettings() {
  const { config } = useDraftSessionStore.getState();
  const saved = config.adapterId ? useProviderSettingsStore.getState().settings[config.adapterId] : undefined;
  return newSessionSettings(config, buildProviders(useAdaptersStore.getState().adapters), saved);
}

async function open(attempt: Attempt): Promise<OpenedSession> {
  const { projectId } = useDraftSessionStore.getState();
  const settings = shownSettings();
  if (!projectId) throw new Error('Choose a project before sending');
  const { serverId, serverEpoch, assertActiveServer } = activeServerGuard();
  const adapter = settings.adapterId ?? 'claude';
  const previous = attempt.created;
  const chat =
    previous?.serverEpoch === serverEpoch &&
    previous.chat.projectId === projectId &&
    previous.chat.adapterId === adapter
      ? previous.chat
      : await createSession(serverId, projectId, adapter, assertActiveServer);
  assertActiveServer();
  attempt.created = { serverEpoch, chat };
  useChatsStore.getState().addChat(chat);
  await persistDraftConfig(chat, settings, assertActiveServer);
  assertActiveServer();
  return { serverId, chat, assertActiveServer };
}

/** Creates the session with the settings on screen, or finds the one an earlier try made. Two sends at once share it. */
export function openFirstSession(draftKey: string): Promise<OpenedSession> {
  const attempt = attemptFor(draftKey);
  return (attempt.opening ??= open(attempt).finally(() => (attempt.opening = undefined)));
}

/** The session has its first message: the next one from this draft starts another. */
export function forgetFirstSession(draftKey: string) {
  firstSessionAttempts.delete(draftKey);
  useDraftSessionStore.getState().forgetChosen(draftKey);
}

export async function sendFirstMessage(draftKey: string, text: string, images: SelectedImage[]): Promise<Chat> {
  const attempt = attemptFor(draftKey);
  const { serverId, chat, assertActiveServer } = await openFirstSession(draftKey);
  // A retry of the same message keeps its key and uploads: a first prompt that did arrive goes in once.
  const identity = JSON.stringify([chat.id, text, images.map(({ uri }) => uri)]);
  if (attempt.submission?.identity !== identity) attempt.submission = { identity, key: Crypto.randomUUID() };
  await sendDraftPrompt(serverId, assertActiveServer, chat, text, images, attempt.submission);
  attempt.submission = undefined;
  assertActiveServer();
  forgetFirstSession(draftKey);
  return chat;
}
