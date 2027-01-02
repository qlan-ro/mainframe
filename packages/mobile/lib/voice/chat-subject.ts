import { router } from 'expo-router';
import { createChatVoiceTarget } from '@qlan-ro/mainframe-client-core/voice/chat-target';
import type { Chat } from '@qlan-ro/mainframe-types';
import { composerDraftKey, updateDraft } from '../../store/composer-drafts';
import { useServersStore, type Server } from '../../store/servers';
import { switchServer } from '../switch-server';
import { ChatFollower } from './chat-follower';
import { chatLocator, watchChatPlace } from './chat-place';
import { leaveVoice, reportOnline, type VoiceSubject } from './voice-session';

/** Unsent words go after whatever the message box already holds. */
export const addToComposer = (draftKey: string, text: string) =>
  updateDraft(draftKey, (draft) => ({ ...draft, text: [draft.text, text].filter(Boolean).join('\n\n') }));

export async function openChat(server: Server, chatId: string): Promise<void> {
  if (useServersStore.getState().activeId !== server.id) await switchServer(server.id);
  router.push({ pathname: '/chat/[chatId]', params: { chatId } });
}

/** A session, a private bot, a coordinator or the assistant, on the worker this phone is connected to. */
export function chatSubject(
  chat: Chat,
  bot: string | undefined,
  server: Server,
  open: () => void,
  name = bot ?? chat.title,
): VoiceSubject {
  return {
    id: chat.id,
    name: name ?? 'New session',
    speaker: bot ?? 'the agent',
    workerId: server.id,
    workerName: server.label,
    shared: false,
    async target() {
      const follower = new ChatFollower({
        server,
        chatId: chat.id,
        locate: chatLocator(server, chat.id, () => leaveVoice(chat.id, 'chat-ended')),
        watch: (moved) => watchChatPlace(chat.id, moved),
        onOnline: reportOnline,
      });
      return createChatVoiceTarget(follower);
    },
    keepDraft: (text) => addToComposer(composerDraftKey(server.id, chat.id), text),
    open,
  };
}
