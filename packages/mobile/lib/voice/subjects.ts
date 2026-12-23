import { router } from 'expo-router';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { createChatVoiceTarget } from '@qlan-ro/mainframe-client-core/voice/chat-target';
import { SharedBotVoiceTarget } from '@qlan-ro/mainframe-client-core/voice/shared-bot-target';
import type { Chat } from '@qlan-ro/mainframe-types';
import { composerDraftKey, updateDraft } from '../../store/composer-drafts';
import { getActiveServerEpoch, type Server } from '../../store/servers';
import { chatDirectory } from '../acp-session';
import type { Account } from '../cloud/account';
import type { SharedProject } from '../shared-bots/directory';
import { addToDraft } from '../shared-bots/drafts';
import { ChatFollower } from './chat-follower';
import { sharedBotSource } from './shared-bot-source';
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

export function sharedBotSubject(account: Account, entry: SharedProject, bot: SharedBot, draft: string): VoiceSubject {
  const { id: projectId, membershipId } = entry.project;
  return {
    id: bot.id,
    name: bot.name,
    workerId: null,
    workerName: bot.workerName,
    shared: true,
    target: async () => new SharedBotVoiceTarget(sharedBotSource(account, entry, bot)),
    keepDraft: (text) => addToDraft(draft, text),
    open: () => router.push({ pathname: '/shared-bot', params: { projectId, membershipId, botId: bot.id } }),
  };
}
