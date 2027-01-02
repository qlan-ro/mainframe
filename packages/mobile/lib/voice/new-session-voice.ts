import { router } from 'expo-router';
import type { Chat } from '@qlan-ro/mainframe-types';
import { isDraftSending } from '../../store/composer-drafts';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../store/draft-session';
import { useServersStore, type Server } from '../../store/servers';
import { openFirstSession } from '../first-message';
import { addToComposer, chatSubject, openChat } from './chat-subject';
import { NewSessionTarget } from './new-session-target';
import { moveVoice, type VoiceSubject } from './voice-session';

interface NewSession {
  readonly draftKey: string;
  readonly projectId: string;
  readonly server: Server;
  /** Shows the session in place of the draft. */
  readonly show: (chat: Chat) => void;
}

/** Voice for the new-session screen. It moves to the session's own chat with the first message. */
export function newSessionVoice({ draftKey, projectId, server, show }: NewSession) {
  let made: { readonly chat: Chat; readonly subject: VoiceSubject } | undefined;
  const isActive = () => useServersStore.getState().activeId === server.id;
  const target = new NewSessionTarget(draftKey, {
    async open() {
      if (!isActive() || useDraftSessionStore.getState().projectId !== projectId) {
        throw new Error('The new session is no longer open.');
      }
      const { chat } = await openFirstSession(draftKey);
      const open = () => void openChat(server, chat.id).catch(() => undefined);
      made = { chat, subject: chatSubject(chat, undefined, server, open) };
      return made.subject.target();
    },
    begun() {
      if (!made) return;
      const { chat, subject } = made;
      moveVoice(draftKey, subject);
      // A message still out may come back, and is then sent to this session again.
      if (!isDraftSending(draftKey)) useDraftSessionStore.getState().forget(draftKey);
      if (isActive()) show(chat);
    },
  });
  const subject: VoiceSubject = {
    id: draftKey,
    name: 'the agent',
    workerId: server.id,
    workerName: server.label,
    shared: false,
    target: async () => target,
    keepDraft: (text) => addToComposer(draftKey, text),
    open: () => router.dismissTo({ pathname: '/chat/[chatId]', params: { chatId: DRAFT_CHAT_ID } }),
  };
  return { subject, target };
}
