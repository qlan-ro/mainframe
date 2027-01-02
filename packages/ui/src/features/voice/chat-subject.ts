import { createChatVoiceTarget } from '@qlan-ro/mainframe-client-core/voice/chat-target';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { openSessionById } from '@/lib/session-nav';
import { useUiPrefs } from '@/store/ui-prefs';
import { chatVoiceSource } from './chat-source';
import type { VoiceSubject } from './voice-session';

/** A session, a private bot, a coordinator or the assistant. `create` makes the daemon chat of a new session. */
export function chatSubject(controller: AcpChatController, name: string, create: () => Promise<unknown>): VoiceSubject {
  return {
    key: controller,
    name,
    shared: false,
    chatId: () => controller.getDaemonId(),
    target: () => createChatVoiceTarget(chatVoiceSource(controller, create)),
    open() {
      // Opening the session that is current already changes nothing, so the view comes back here.
      useUiPrefs.getState().setSidebarView('chats');
      openSessionById(controller.getDaemonId());
    },
  };
}
