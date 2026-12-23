import { useState } from 'react';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudProjectSettings } from '@qlan-ro/mainframe-client-core/api/cloud-project-settings';
import { saveCloudProjectSettings, useCloudProjectSettings } from '../../cloud/cloud-project-settings';
import type { ProjectAccess } from '../../cloud/project-knowledge';
import { SettingsSection } from '../../settings/panes/shared/SettingsSection';
import { ToggleRow } from '../../settings/panes/shared/ToggleRow';
import { Failure } from './Failure';

const EXPLAINED =
  'Each person talks on their own OpenAI account, so OpenAI receives what they say and, in Live, the bot’s answers.';

function useSave(access: ProjectAccess, value: CloudProjectSettings | undefined) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function save(sharedBotVoice: boolean) {
    if (!value) return;
    setSaving(true);
    setError('');
    try {
      await saveCloudProjectSettings(access, { ...value, sharedBotVoice });
    } catch (failure) {
      const stale = failure instanceof CloudError && failure.code === 'stale_revision';
      setError(
        stale
          ? 'This changed somewhere else meanwhile. Check it and try again.'
          : 'Couldn’t save the change. Try again.',
      );
    } finally {
      setSaving(false);
    }
  }
  return { saving, error, save };
}

/** Whether people may talk to this project's shared bots. The owner decides for everyone. */
export function SharedBotVoiceSetting({ access }: { access: ProjectAccess }) {
  const settings = useCloudProjectSettings(access);
  const value = settings?.value;
  const { saving, error, save } = useSave(access, value);
  const owner = access.project.role === 'owner';
  return (
    <SettingsSection title="Voice" testId="project-voice">
      {value ? (
        <ToggleRow
          label="Voice with shared bots"
          description={owner ? EXPLAINED : `${EXPLAINED} Only the project owner can change this.`}
          checked={value.sharedBotVoice}
          disabled={!owner || saving}
          onChange={(next) => void save(next)}
          testId="project-shared-bot-voice"
        />
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {settings?.failed
            ? 'Couldn’t load this setting. It’ll appear when the project reconnects.'
            : 'Loading the voice setting…'}
        </p>
      )}
      <Failure>{error}</Failure>
    </SettingsSection>
  );
}
