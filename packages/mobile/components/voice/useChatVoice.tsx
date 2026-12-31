import { useContext, useMemo } from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { useChatName } from '../../lib/bot-names';
import { chatSubject, openChat } from '../../lib/voice/chat-subject';
import { expectAnswer, sendAloud } from '../../lib/voice/voice-session';
import { useServersStore } from '../../store/servers';
import { OpenedConversation } from '../conversations/OpenedConversation';
import { VoiceElsewhere } from './VoiceBar';
import { VoiceButton } from './VoiceButton';
import { VoiceSlot } from './VoiceSlot';

/** A chat that offers no voice still shows the voice of another one. */
const ELSEWHERE = { panel: <VoiceElsewhere framed />, button: null, send: () => false, expect: () => {} };

/** Voice for the chat on screen, whose panel stands above the message box, once the chat and its worker are known. */
export function useChatVoice(chat: Chat | undefined) {
  const opened = useContext(OpenedConversation);
  const server = useServersStore((s) => s.servers.find(({ id }) => id === s.activeId));
  const bot = opened?.bot?.name;
  const reopen = opened?.reopen;
  const nameOf = useChatName();
  const subject = useMemo(() => {
    if (!chat || !server) return undefined;
    const open = async () => (reopen ? reopen() : openChat(server, chat.id));
    const name = opened?.title ?? nameOf(chat);
    return chatSubject(chat, bot, server, () => void open().catch(() => undefined), name);
  }, [chat, server, bot, reopen, nameOf, opened?.title]);
  if (!subject) return ELSEWHERE;
  return {
    panel: <VoiceSlot framed subject={subject} />,
    button: <VoiceButton subject={subject} />,
    /** Sends typed text aloud. False when voice is not on here, or cannot take it now. */
    send: (text: string) => sendAloud(subject.id, text),
    /** Reads the answer to a message that goes out the ordinary way. Call it before the send. */
    expect: (text: string) => expectAnswer(subject.id, text),
  };
}
