import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ModeChoice } from '@/features/voice/ModeChoice';
import { rememberMode, useVoicePrefs } from '@/features/voice/voice-prefs';
import { SettingRow } from '../shared/SettingRow';

const SHARED = {
  live: 'What you say is sent as you speak, and the people who can read the chat see it.',
  exact: 'What you say waits in the message box until you press Send.',
};

export function ConversationSettings() {
  const { mode, sharedMode } = useVoicePrefs();
  return (
    <div className="flex flex-col gap-1">
      <ModeChoice mode={mode} change={(next) => rememberMode(false, next)} testId="voice-default" />
      <SettingRow title="With shared project bots" description={SHARED[sharedMode]}>
        <Select value={sharedMode} onValueChange={(next) => rememberMode(true, next === 'live' ? 'live' : 'exact')}>
          <SelectTrigger
            aria-label="Mode with shared project bots"
            data-testid="voice-shared-mode"
            className="w-36 shrink-0"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="live" data-testid="voice-shared-mode-live">
              Live
            </SelectItem>
            <SelectItem value="exact" data-testid="voice-shared-mode-exact">
              Exact
            </SelectItem>
          </SelectContent>
        </Select>
      </SettingRow>
    </div>
  );
}
