import { SettingsSection } from '../shared/SettingsSection';
import { ConversationSettings } from './ConversationSettings';
import { ReadingSettings } from './ReadingSettings';
import { VoiceKeys } from './VoiceKeys';

export function VoicePane() {
  return (
    <div data-testid="settings-pane-voice" className="flex flex-col">
      <SettingsSection
        title="OpenAI key"
        testId="voice-keys"
        description="Voice conversations run on your own OpenAI account, and OpenAI bills you. This Mac’s key is used when you talk here, whichever worker the chat runs on. Your phone uses the key of the worker its chat runs on, or of another paired worker if that one has none."
      >
        <VoiceKeys />
      </SettingsSection>
      <SettingsSection
        title="Conversations"
        description="How a conversation starts. Switching while you talk changes it here too."
      >
        <ConversationSettings />
      </SettingsSection>
      <SettingsSection
        title="Reading aloud"
        description="Used for Read aloud on a reply and for Exact. It needs no key, and nothing is sent to OpenAI."
      >
        <ReadingSettings />
      </SettingsSection>
    </div>
  );
}
