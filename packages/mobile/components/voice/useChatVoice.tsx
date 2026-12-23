import { useContext, useMemo } from 'react';
import { router } from 'expo-router';
import type { Chat } from '@qlan-ro/mainframe-types';
import { chatSubject } from '../../lib/voice/chat-subject';
import { switchServer } from '../../lib/switch-server';
import { useServersStore } from '../../store/servers';
import { OpenedConversation } from '../conversations/OpenedConversation';
import { VoiceButton } from './VoiceButton';
import { VoiceSlot } from './VoiceSlot';

/** Voice for the chat on screen, once the chat and its worker are known. */
export function useChatVoice(chat: Chat | undefined) {
  const opened = useContext(OpenedConversation);
  const server = useServersStore((s) => s.servers.find(({ id }) => id === s.activeId));
  const name = opened?.name ?? chat?.title ?? 'the agent';
  const reopen = opened?.reopen;
  const subject = useMemo(() => {
    if (!chat || !server) return undefined;
    const open = async () => {
      if (reopen) return reopen();
      if (useServersStore.getState().activeId !== server.id) await switchServer(server.id);
      router.push({ pathname: '/chat/[chatId]', params: { chatId: chat.id } });
    };
    return chatSubject(chat, name, server, () => void open().catch(() => undefined));
  }, [chat, server, name, reopen]);
  if (!subject) return undefined;
  return { panel: <VoiceSlot subject={subject} />, button: <VoiceButton subject={subject} /> };
}
