import { useEffect, useRef, useState } from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { router } from 'expo-router';
import { View } from 'react-native';
import { sendFirstMessage } from '../../lib/first-message';
import { refreshSettings } from '../../lib/switch-server';
import { carryDraft, composerDraftKey, finishSend, isSentAgain } from '../../store/composer-drafts';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../store/draft-session';
import { useServersStore } from '../../store/servers';
import { useProjectsStore } from '../../store/projects';
import { ChatHeader } from './ChatHeader';
import { Composer } from './Composer';
import { ComposerNotes } from './composer/ComposerNotes';
import { useDraftNotice } from './composer/useDraftNotice';
import { ConnectionLine } from './ConnectionLine';
import { useLostWorker } from '../../hooks/useLostWorker';
import { useProjectBots } from '../../hooks/useProjectBots';
import { useNewSessionVoice } from '../voice/useNewSessionVoice';

export function DraftChat() {
  const projectId = useDraftSessionStore((s) => s.projectId);
  const adapterId = useDraftSessionStore((s) => s.config.adapterId);
  const project = useProjectsStore((s) => s.projects.find((item) => item.id === projectId));
  // Fixed while the screen is open: sending clears the chosen project before the screen closes.
  const [draftKey] = useState(() =>
    composerDraftKey(useServersStore.getState().activeId, DRAFT_CHAT_ID, projectId ?? ''),
  );
  const lost = useLostWorker() !== undefined;
  const bots = useProjectBots(projectId);
  useDraftNotice(draftKey);
  useEffect(refreshSettings, []);
  const open = useRef(true);
  const shown = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  /** What is still unsent goes along. Opens once: a first message sent while voice is on is reported by both. */
  const show = (chat: Chat) => {
    const reopened = shown.current && useDraftSessionStore.getState().draftKey === draftKey;
    if (reopened || (!open.current && !shown.current)) return;
    carryDraft(draftKey, composerDraftKey(useServersStore.getState().activeId, chat.id));
    if (shown.current) return;
    shown.current = true;
    useDraftSessionStore.getState().clear();
    router.setParams({ chatId: chat.id });
  };
  const voice = useNewSessionVoice(draftKey, projectId, show);

  return (
    <View className="flex-1 bg-mv-content">
      <ChatHeader chat={undefined} isWorking={false} title="New session" />
      <View className="flex-1" />
      <ConnectionLine />
      <ComposerNotes chatId={DRAFT_CHAT_ID} draftKey={draftKey} projectId={projectId ?? undefined} bots={bots} />
      <Composer
        shared
        voice={voice}
        chatId={DRAFT_CHAT_ID}
        draftKey={draftKey}
        projectId={projectId ?? undefined}
        projectPath={project?.path}
        adapterId={adapterId}
        sendDisabled={lost}
        onSend={async (text, images) => {
          // What voice cannot take, it gives back to this draft.
          if (!images.length && !isSentAgain(draftKey) && voice.send(text)) return;
          const chat = await voice.around(text, (voiceChat) => sendFirstMessage(draftKey, text, images, voiceChat));
          if (!chat) return;
          finishSend(draftKey);
          show(chat);
        }}
      />
    </View>
  );
}
