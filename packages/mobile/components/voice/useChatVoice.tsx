import { useContext, useMemo } from 'react';
import { router } from 'expo-router';
import type { Chat } from '@qlan-ro/mainframe-types';
import { chatSubject } from '../../lib/voice/chat-subject';
import { sendAloud } from '../../lib/voice/voice-session';
import { switchServer } from '../../lib/switch-server';
import { useServersStore } from '../../store/servers';
import { OpenedConversation } from '../conversations/OpenedConversation';
import { VoiceElsewhere } from './VoiceBar';
import { VoiceButton } from './VoiceButton';
import { VoiceSlot } from './VoiceSlot';

/** A chat that offers no voice still shows the voice of another one. */
export const ELSEWHERE = { panel: <VoiceElsewhere />, button: null, send: () => false };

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
  if (!subject) return ELSEWHERE;
  return {
    panel: <VoiceSlot subject={subject} />,
    button: <VoiceButton subject={subject} />,
    /** Sends typed text aloud. False when voice is not on here, or cannot take it now. */
    send: (text: string) => sendAloud(subject.id, text),
  };
}
