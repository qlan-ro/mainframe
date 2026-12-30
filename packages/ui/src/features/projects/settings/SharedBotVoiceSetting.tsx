import { useId, useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudProjectSettings } from '@qlan-ro/mainframe-client-core/api/cloud-project-settings';
import { saveCloudProjectSettings, useCloudProjectSettings } from '../../cloud/cloud-project-settings';
import type { ProjectAccess } from '../../cloud/project-knowledge';
import { SettingGroup } from '../../settings/panes/shared/SettingGroup';
import { SettingRow } from '../../settings/panes/shared/SettingRow';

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
  const id = useId();
  const settings = useCloudProjectSettings(access);
  const value = settings?.value;
  const { saving, error, save } = useSave(access, value);
  const owner = access.project.role === 'owner';
  const unread = settings?.failed && 'Couldn’t load this setting. It’ll appear when the project reconnects.';
  return (
    <SettingGroup title="Voice">
      <SettingRow
        label="Voice with shared bots"
        htmlFor={owner ? id : undefined}
        description={(!value && unread) || EXPLAINED}
        descriptionId={`${id}-help`}
        error={error}
        testId="project-voice"
      >
        {value && owner && (
          <Switch
            id={id}
            aria-describedby={`${id}-help`}
            data-testid="project-shared-bot-voice"
            checked={value.sharedBotVoice}
            disabled={saving}
            onCheckedChange={(next) => void save(next)}
          />
        )}
        {value && !owner && <span className="text-sm text-ink-secondary">{value.sharedBotVoice ? 'On' : 'Off'}</span>}
      </SettingRow>
    </SettingGroup>
  );
}
