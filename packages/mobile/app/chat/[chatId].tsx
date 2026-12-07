import { useSettingsStore } from '../../store/settings';
import { EmbeddedChat } from '../../components/chat/embed/EmbeddedChat';
import { transcriptEmbedEnabled } from '../../lib/transcript-bridge';
import { useState, useCallback } from 'react';
import { Alert, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChatTranscript } from '../../components/chat/ChatTranscript';
import { useChatInterrupt } from '../../hooks/useChatSession';
import { useStopRun } from '../../hooks/useStopRun';
import { useChatsStore } from '../../store/chats';
import { useProjectsStore } from '../../store/projects';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../store/draft-session';
import { createChat, editQueuedMessage } from '../../lib/api';
import { removeQueuedSend } from '../../lib/queued-messages';
import { persistDraftConfig } from '../../components/chat/composer/config-api';
import { sendChatMessage } from '../../lib/send-message';
import { daemonClient } from '../../lib/daemon-client';
import { attachChatSession, detachChatSession } from '../../lib/acp/sessions';
import type { QueuedDraft } from '../../components/chat/composer/queued-draft';
import { Composer } from '../../components/chat/Composer';
import type { SelectedImage } from '../../components/chat/Composer';
import { ReadOnlyFooter } from '../../components/chat/ReadOnlyFooter';
import { isTaskChat } from '../../lib/delegation';

export default function ChatDetailScreen() {
  const { chatId, kind } = useLocalSearchParams<{ chatId: string; kind?: string }>();
  const chat = useChatsStore((s) => s.chats.find((c) => c.id === chatId));
  useFocusEffect(
    useCallback(() => {
      const { focusChat } = useChatsStore.getState();
      focusChat(chatId);
      return () => focusChat(null);
    }, [chatId]),
  );
  const sharedTranscript = useSettingsStore((s) => s.sharedTranscript);
  const openedTask = kind === 'task';
  const readOnly = openedTask || (chat != null && isTaskChat(chat));
  if (transcriptEmbedEnabled && sharedTranscript && chatId && chatId !== DRAFT_CHAT_ID) {
    return <EmbeddedChat key={chatId} chatId={chatId} readOnly={readOnly} openedTask={openedTask} />;
  }
  return <NativeChatDetail chatId={chatId} readOnly={readOnly} openedTask={openedTask} />;
}

function NativeChatDetail({
  chatId,
  readOnly,
  openedTask,
}: {
  chatId: string;
  readOnly: boolean;
  openedTask: boolean;
}) {
  const isDraft = chatId === DRAFT_CHAT_ID;
  const chat = useChatsStore((s) => s.chats.find((c) => c.id === chatId));
  const draftProjectId = useDraftSessionStore((s) => s.projectId);
  const draftAdapterId = useDraftSessionStore((s) => s.config.adapterId);
  const projectId = isDraft ? draftProjectId : chat?.projectId;
  const project = useProjectsStore((s) => s.projects.find((p) => p.id === projectId));
  const [copiedDraft, setCopiedDraft] = useState<QueuedDraft | null>(null);
  const [prefillText, setPrefillText] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);

  const isWorking = useChatsStore((s) => s.runStates.get(chatId) === 'running');
  const interrupt = useChatInterrupt(chatId);
  const { isStopping, stop } = useStopRun(chatId, isWorking, interrupt);

  // First send of a draft: create the daemon chat now, seed the config chosen in
  // the composer, deliver the opening message, then adopt the real id in place
  // (no remount) so the live session takes over seamlessly.
  const createAndSend = useCallback(
    async (
      text: string,
      images: SelectedImage[],
      metadata?: { command?: { name: string; source: string; args?: string } },
    ) => {
      const { projectId: pid, config } = useDraftSessionStore.getState();
      if (!pid) return;
      try {
        const created = await createChat(pid, config.adapterId ?? 'claude');
        await persistDraftConfig(created.id, config);
        useChatsStore.getState().addChat(created);
        daemonClient.resumeChat(created.id);
        await attachChatSession(created.id, created.adapterId);
        try {
          await sendChatMessage(created.id, text, images, metadata);
        } finally {
          if (transcriptEmbedEnabled && useSettingsStore.getState().sharedTranscript) detachChatSession(created.id);
        }
        useDraftSessionStore.getState().clear();
        router.setParams({ chatId: created.id });
      } catch (err) {
        console.warn('[chat] draft create+send failed', err);
      }
    },
    [],
  );

  const handleEditQueued = useCallback((messageId: string, text: string) => {
    setEditingMessageId(messageId);
    setPrefillText(text);
  }, []);

  const handleCancelQueued = useCallback(
    (messageId: string) => {
      void removeQueuedSend(chatId, messageId)
        .then((notice) => {
          if (notice) Alert.alert(notice.title, notice.message);
        })
        .catch((err) => {
          console.warn('[chat] cancelQueuedMessage failed', err);
        });
    },
    [chatId],
  );

  const handleCopyQueued = useCallback((draft: QueuedDraft) => {
    setEditingMessageId(null);
    setPrefillText(null);
    setCopiedDraft((current) =>
      current
        ? {
            text: [current.text, draft.text].filter(Boolean).join('\n\n'),
            images: [...current.images, ...draft.images],
          }
        : draft,
    );
  }, []);

  const handleSend = useCallback(
    async (
      text: string,
      images: SelectedImage[],
      metadata?: { command?: { name: string; source: string; args?: string } },
    ) => {
      if (isDraft) return createAndSend(text, images, metadata);
      if (editingMessageId) {
        await editQueuedMessage(chatId, editingMessageId, text);
        setEditingMessageId(null);
        if (images.length > 0) Alert.alert('Images kept in the composer', 'Queued edits can update the text only.');
        return;
      }
      return sendChatMessage(chatId, text, images, metadata);
    },
    [isDraft, createAndSend, chatId, editingMessageId],
  );

  const clearCopiedDraft = useCallback(() => setCopiedDraft(null), []);
  const clearPrefill = useCallback(() => setPrefillText(null), []);
  const cancelEdit = useCallback(() => setEditingMessageId(null), []);

  return (
    <View className="flex-1 bg-mv-window-bg">
      <ChatTranscript
        chatId={chatId}
        chat={chat}
        adapterId={chat?.adapterId ?? draftAdapterId}
        projectPath={project?.path}
        isDraft={isDraft}
        openedTask={openedTask}
        readOnly={readOnly}
        isStopping={isStopping}
        onEditQueued={handleEditQueued}
        onCopyQueued={handleCopyQueued}
        onCancelQueued={handleCancelQueued}
      />
      {readOnly ? (
        <ReadOnlyFooter />
      ) : (
        <Composer
          onSend={handleSend}
          chatId={chatId}
          projectId={projectId ?? undefined}
          projectPath={project?.path}
          adapterId={chat?.adapterId ?? draftAdapterId}
          prefillText={prefillText}
          copiedDraft={copiedDraft}
          onCopiedDraftConsumed={clearCopiedDraft}
          onPrefillConsumed={clearPrefill}
          isEditing={!!editingMessageId}
          onCancelEdit={cancelEdit}
          isWorking={isWorking}
          isStopping={isStopping}
          onStop={stop}
        />
      )}
    </View>
  );
}
