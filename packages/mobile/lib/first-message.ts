/** A new session is created with its first message, typed or spoken. */
import type { Chat } from '@qlan-ro/mainframe-types';
import * as Crypto from 'expo-crypto';
import type { SelectedImage } from '../components/chat/Composer';
import { persistDraftConfig } from '../components/chat/composer/config-api';
import { useChatsStore } from '../store/chats';
import { useDraftSessionStore } from '../store/draft-session';
import { getActiveServerEpoch, useServersStore } from '../store/servers';
import { createSession } from './acp-session';
import { sendDraftPrompt, type DraftSubmission } from './send-draft-prompt';

interface Opened {
  readonly serverId: string;
  readonly chat: Chat;
  readonly assertActiveServer: () => void;
}

type Attempt = {
  opening?: Promise<Opened>;
  created?: { serverEpoch: number; chat: Chat };
  submission?: DraftSubmission & { identity: string };
};

/** Kept with the stored draft: reopening it and sending again must not start a second session. */
const attempts = new Map<string, Attempt>();

function attemptFor(draftKey: string): Attempt {
  const attempt = attempts.get(draftKey) ?? {};
  attempts.set(draftKey, attempt);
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

async function open(attempt: Attempt): Promise<Opened> {
  const { projectId, config } = useDraftSessionStore.getState();
  if (!projectId) throw new Error('Choose a project before sending');
  const { serverId, serverEpoch, assertActiveServer } = activeServerGuard();
  const adapter = config.adapterId ?? 'claude';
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
  await persistDraftConfig(chat, config, assertActiveServer);
  assertActiveServer();
  return { serverId, chat, assertActiveServer };
}

/** Creates the session with the draft's choices, or finds the one an earlier try made. Two sends at once share it. */
export function openFirstSession(draftKey: string): Promise<Opened> {
  const attempt = attemptFor(draftKey);
  return (attempt.opening ??= open(attempt).finally(() => (attempt.opening = undefined)));
}

/** The session has its first message: the next one from this draft starts another. */
export const forgetFirstSession = (draftKey: string) => void attempts.delete(draftKey);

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
