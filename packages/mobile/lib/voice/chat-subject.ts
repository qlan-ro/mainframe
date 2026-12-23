import { createChatVoiceTarget } from '@qlan-ro/mainframe-client-core/voice/chat-target';
import type { Chat } from '@qlan-ro/mainframe-types';
import { composerDraftKey, updateDraft } from '../../store/composer-drafts';
import { getActiveServerEpoch, type Server } from '../../store/servers';
import { chatDirectory } from '../acp-session';
import { ChatFollower } from './chat-follower';
import { useVoiceUi, type VoiceSubject } from './voice-session';

/** A session, a private bot, a coordinator or the assistant, on the worker this phone is connected to. */
export function chatSubject(chat: Chat, name: string, server: Server, open: () => void): VoiceSubject {
  return {
    id: chat.id,
    name,
    workerId: server.id,
    workerName: server.label,
    shared: false,
    async target() {
      const epoch = getActiveServerEpoch();
      const cwd = await chatDirectory(chat, () => {
        if (epoch !== getActiveServerEpoch()) throw new Error('The worker changed.');
      });
      const onOnline = (workerOnline: boolean) => useVoiceUi.setState({ workerOnline });
      return createChatVoiceTarget(new ChatFollower({ server, chat, cwd, onOnline }));
    },
    keepDraft: (text) =>
      updateDraft(composerDraftKey(server.id, chat.id), (draft) => ({
        ...draft,
        text: [draft.text, text].filter(Boolean).join('\n\n'),
      })),
    open,
  };
}
