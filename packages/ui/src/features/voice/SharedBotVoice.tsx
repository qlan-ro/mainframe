import { useMemo } from 'react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { useCloudProjectSettings } from '@/features/cloud/cloud-project-settings';
import type { Scope } from '@/features/shared-bots/audience';
import { sharedBotSubject } from './shared-bot-subject';
import { askForVoice, useVoiceIsHere, useVoiceSnapshot, voiceEngine, type VoiceSubject } from './voice-session';
import { VoiceButton } from './VoiceButton';
import { VoicePanel } from './VoicePanel';

const OFF = {
  owner: 'Voice with shared bots is off. You can allow it in the project’s settings.',
  member: 'The project’s owner has not allowed voice with shared bots.',
};

export interface SharedBotVoice {
  readonly subject: VoiceSubject;
  /** Why this person can't talk to the bot. Starting asks Cloud again, so an unread setting blocks nothing here. */
  readonly off?: string;
}

export function useSharedBotVoice(scope: Scope, localId: string, bot: SharedBot): SharedBotVoice {
  const { account, project } = scope;
  const settings = useCloudProjectSettings(scope);
  const subject = useMemo(() => sharedBotSubject({ account, project }, localId, bot), [account, project, localId, bot]);
  return { subject, off: settings?.value?.sharedBotVoice === false ? OFF[project.role] : undefined };
}

/**
 * How the message box sends while voice is on in this chat: through voice, so that the answer is read. False
 * when voice can't take the text now. Undefined until voice knows who reads it.
 */
export function useSendAloud({ subject }: SharedBotVoice): ((text: string) => boolean) | undefined {
  const { audience } = useVoiceSnapshot();
  const here = useVoiceIsHere(subject.key);
  return here && audience ? (text) => voiceEngine.sendDraft(text) : undefined;
}

/** In a shared bot's message box: the panel while voice is on in this chat. */
export function SharedBotVoicePanel({ voice: { subject } }: { voice: SharedBotVoice }) {
  return useVoiceIsHere(subject.key) ? <VoicePanel name={subject.name} /> : null;
}

/** Beside Send. */
export function SharedBotVoiceButton({ voice: { subject, off } }: { voice: SharedBotVoice }) {
  const here = useVoiceIsHere(subject.key);
  return (
    <VoiceButton
      dictate
      name={subject.name}
      testId="shared-bot-voice"
      off={here ? 'Voice is already on' : off}
      start={() => void askForVoice(subject)}
    />
  );
}
