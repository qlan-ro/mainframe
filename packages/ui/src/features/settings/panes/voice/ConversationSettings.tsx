import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { ModeChoice } from '@/features/voice/ModeChoice';
import { rememberMode, useVoicePrefs } from '@/features/voice/voice-prefs';
import { PickerRow } from '../shared/PickerRow';

const MODES: { id: VoiceMode; label: string }[] = [
  { id: 'live', label: 'Live' },
  { id: 'exact', label: 'Exact' },
];

const SHARED = {
  live: 'What you say is sent as you speak, and the people who can read the chat see it.',
  exact: 'What you say waits in the message box until you press Send.',
};

export function ConversationSettings() {
  const { mode, sharedMode } = useVoicePrefs();
  return (
    <div className="flex flex-col gap-1">
      <ModeChoice mode={mode} change={(next) => rememberMode(false, next)} testId="voice-default" />
      <PickerRow
        label="With shared project bots"
        description={SHARED[sharedMode]}
        options={MODES}
        current={sharedMode}
        prefix="voice-shared-mode"
        onSelect={(next) => rememberMode(true, next)}
      />
    </div>
  );
}
