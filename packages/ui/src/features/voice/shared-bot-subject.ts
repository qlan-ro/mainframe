import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { placedName } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import { sharedBotVoiceSource } from '@qlan-ro/mainframe-client-core/voice/shared-bot-source';
import { SharedBotVoiceTarget } from '@qlan-ro/mainframe-client-core/voice/shared-bot-target';
import { openDirectConversation } from '@/features/shared-bots/api';
import type { Scope } from '@/features/shared-bots/audience';
import { addToDraft, draftKey } from '@/features/shared-bots/drafts';
import { botOrigin } from '@/features/shared-bots/endpoint';
import { connectBot } from '@/features/shared-bots/gateway';
import { useUiPrefs } from '@/store/ui-prefs';
import type { VoiceSubject } from './voice-session';

const readersOf = ({ audience, name, workerName }: SharedBot) =>
  audience === 'selected' ? `The people chosen for ${name}` : `Everyone with access to ${workerName}`;

/** This person's own chat with a shared bot. `localId` is their local copy of the project. */
export function sharedBotSubject({ account, project }: Scope, localId: string, bot: SharedBot): VoiceSubject {
  const draft = draftKey(account.profile.id, project.id, project.membershipId, bot.id);
  return {
    key: draft,
    name: placedName(bot.name, project.name),
    shared: true,
    target: () =>
      new SharedBotVoiceTarget(
        sharedBotVoiceSource({
          transport: account.transport,
          project,
          bot,
          connect: (bots) => connectBot(bots, bot.id, botOrigin(bot.id)),
          readers: readersOf,
        }),
      ),
    keepDraft: (text) => addToDraft(draft, text),
    open() {
      useUiPrefs.getState().setSidebarView('chats');
      openDirectConversation(localId, bot.id);
    },
  };
}
