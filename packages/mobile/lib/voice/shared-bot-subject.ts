import { router } from 'expo-router';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { placedName } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import { SharedBotVoiceTarget } from '@qlan-ro/mainframe-client-core/voice/shared-bot-target';
import type { Account } from '../cloud/account';
import type { SharedProject } from '../shared-bots/directory';
import { keepVoiceDraft } from '../shared-bots/drafts';
import { sharedBotSource } from './shared-bot-source';
import { reportOnline, type VoiceSubject } from './voice-session';

export function sharedBotSubject(account: Account, entry: SharedProject, bot: SharedBot, draft: string): VoiceSubject {
  const { id: projectId, membershipId } = entry.project;
  return {
    id: bot.id,
    name: placedName(bot.name, entry.project.name),
    speaker: bot.name,
    workerId: null,
    workerName: bot.workerName,
    shared: true,
    target: async () => new SharedBotVoiceTarget(sharedBotSource(account, entry, bot, reportOnline)),
    keepDraft: (text) => keepVoiceDraft(account, draft, text),
    open: () => router.push({ pathname: '/shared-bot', params: { projectId, membershipId, botId: bot.id } }),
  };
}
