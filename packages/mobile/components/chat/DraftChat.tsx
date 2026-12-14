import { useRef } from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { View } from 'react-native';
import { createSession } from '../../lib/acp-session';
import { sendDraftPrompt, type DraftSubmission } from '../../lib/send-draft-prompt';
import { useChatsStore } from '../../store/chats';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../store/draft-session';
import { getActiveServerEpoch, useServersStore } from '../../store/servers';
import { useProjectsStore } from '../../store/projects';
import { ChatHeader } from './ChatHeader';
import { Composer } from './Composer';
import { persistDraftConfig } from './composer/config-api';

export function DraftChat() {
  const created = useRef<{ serverEpoch: number; chat: Chat }>(undefined);
  const submission = useRef<DraftSubmission & { identity: string }>(undefined);
  const projectId = useDraftSessionStore((s) => s.projectId);
  const adapterId = useDraftSessionStore((s) => s.config.adapterId);
  const project = useProjectsStore((s) => s.projects.find((item) => item.id === projectId));

  return (
    <View className="flex-1 bg-mv-content">
      <ChatHeader chat={undefined} isWorking={false} title="New session" />
      <View className="flex-1" />
      <Composer
        shared
        chatId={DRAFT_CHAT_ID}
        projectId={projectId ?? undefined}
        projectPath={project?.path}
        adapterId={adapterId}
        onSend={async (text, images, metadata) => {
          const draft = useDraftSessionStore.getState();
          if (!draft.projectId) throw new Error('Choose a project before sending');
          const serverId = useServersStore.getState().activeId;
          if (!serverId) throw new Error('Pairing required');
          const serverEpoch = getActiveServerEpoch();
          const assertActiveServer = () => {
            if (getActiveServerEpoch() !== serverEpoch) throw new Error('Active server changed');
          };
          const adapter = draft.config.adapterId ?? 'claude';
          const previous = created.current;
          const chat =
            previous?.serverEpoch === serverEpoch &&
            previous.chat.projectId === draft.projectId &&
            previous.chat.adapterId === adapter
              ? previous.chat
              : await createSession(serverId, draft.projectId, adapter, assertActiveServer);
          assertActiveServer();
          created.current = { serverEpoch, chat };
          useChatsStore.getState().addChat(chat);
          await persistDraftConfig(chat, draft.config, assertActiveServer);
          assertActiveServer();
          // A retry of the same message keeps its key and uploads: a first prompt that did arrive goes in once.
          const identity = JSON.stringify([chat.id, text, images.map(({ uri }) => uri), metadata?.command ?? null]);
          if (submission.current?.identity !== identity) submission.current = { identity, key: Crypto.randomUUID() };
          await sendDraftPrompt(serverId, assertActiveServer, chat, text, images, metadata, submission.current);
          submission.current = undefined;
          assertActiveServer();
          draft.clear();
          assertActiveServer();
          router.setParams({ chatId: chat.id });
        }}
      />
    </View>
  );
}
