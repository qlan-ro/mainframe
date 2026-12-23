import { useEffect, useRef, useState } from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { View } from 'react-native';
import { createSession } from '../../lib/acp-session';
import { sendDraftPrompt, type DraftSubmission } from '../../lib/send-draft-prompt';
import { useChatsStore } from '../../store/chats';
import { composerDraftKey } from '../../store/composer-drafts';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../store/draft-session';
import { getActiveServerEpoch, useServersStore } from '../../store/servers';
import { useProjectsStore } from '../../store/projects';
import { ChatHeader } from './ChatHeader';
import { Composer, type SelectedImage } from './Composer';
import { ELSEWHERE } from '../voice/useChatVoice';
import { persistDraftConfig } from './composer/config-api';

type Attempt = { created?: { serverEpoch: number; chat: Chat }; submission?: DraftSubmission & { identity: string } };

/** Kept with the stored draft: reopening it and sending again must not start a second session. */
const attempts = new Map<string, Attempt>();

function activeServerGuard() {
  const serverId = useServersStore.getState().activeId;
  if (!serverId) throw new Error('Pairing required');
  const serverEpoch = getActiveServerEpoch();
  const assertActiveServer = () => {
    if (getActiveServerEpoch() !== serverEpoch) throw new Error('Active server changed');
  };
  return { serverId, serverEpoch, assertActiveServer };
}

/** Creates the session, or finds the one an earlier try made, and sends its first message. */
async function sendFirstMessage(draftKey: string, text: string, images: SelectedImage[]) {
  const { projectId, config } = useDraftSessionStore.getState();
  if (!projectId) throw new Error('Choose a project before sending');
  const { serverId, serverEpoch, assertActiveServer } = activeServerGuard();
  const attempt = attempts.get(draftKey) ?? {};
  attempts.set(draftKey, attempt);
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
  // A retry of the same message keeps its key and uploads: a first prompt that did arrive goes in once.
  const identity = JSON.stringify([chat.id, text, images.map(({ uri }) => uri)]);
  if (attempt.submission?.identity !== identity) attempt.submission = { identity, key: Crypto.randomUUID() };
  await sendDraftPrompt(serverId, assertActiveServer, chat, text, images, attempt.submission);
  attempt.submission = undefined;
  assertActiveServer();
  attempts.delete(draftKey);
  return chat;
}

export function DraftChat() {
  const projectId = useDraftSessionStore((s) => s.projectId);
  const adapterId = useDraftSessionStore((s) => s.config.adapterId);
  const project = useProjectsStore((s) => s.projects.find((item) => item.id === projectId));
  // Fixed while the screen is open: sending clears the chosen project before the screen closes.
  const [draftKey] = useState(() =>
    composerDraftKey(useServersStore.getState().activeId, DRAFT_CHAT_ID, projectId ?? ''),
  );
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  return (
    <View className="flex-1 bg-mv-content">
      <ChatHeader chat={undefined} isWorking={false} title="New session" />
      <View className="flex-1" />
      <Composer
        shared
        voice={ELSEWHERE}
        chatId={DRAFT_CHAT_ID}
        draftKey={draftKey}
        projectId={projectId ?? undefined}
        projectPath={project?.path}
        adapterId={adapterId}
        onSend={async (text, images) => {
          const chat = await sendFirstMessage(draftKey, text, images);
          if (!open.current) return;
          useDraftSessionStore.getState().clear();
          router.setParams({ chatId: chat.id });
        }}
      />
    </View>
  );
}
