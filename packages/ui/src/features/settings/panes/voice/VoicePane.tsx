import { SettingsSection } from '../shared/SettingsSection';

import { ReadingSettings } from './ReadingSettings';
import { VoiceKeys } from './VoiceKeys';

export function VoicePane() {
  return (
    <div data-testid="settings-pane-voice" className="flex flex-col">
      <SettingsSection
        title="OpenAI key"
        testId="voice-keys"
        description="Voice conversations run on your own OpenAI account, and OpenAI bills you. This Mac’s key is used when you talk here, whichever worker the session runs on. Your phone uses the key of the worker its session runs on, or of another paired worker if that one has none."
      >
        <VoiceKeys />
      </SettingsSection>
      <SettingsSection
        title="Reading aloud"
        description="Used for Read aloud on a reply. It needs no key, and nothing is sent to OpenAI."
      >
        <ReadingSettings />
      </SettingsSection>
    </div>
  );
}
