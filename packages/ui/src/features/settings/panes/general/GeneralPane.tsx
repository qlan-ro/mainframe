import { useEffect, useState } from 'react';
import { useHost } from '@/lib/host';
import type { UpdateChannel } from '@qlan-ro/mainframe-types';
import { recheckAppUpdate } from '../../../../store/app-update';
import { useSettingsStore } from '../../../../store/settings';
import { updateGeneralSettings } from '../../../../lib/api/settings';
import { AppearanceControls } from './AppearanceControls';
import { PickerRow } from '../shared/PickerRow';
import { saveErrorMessage } from '../shared/SaveError';

function Version() {
  const host = useHost();
  const [version, set] = useState('');
  useEffect(() => {
    void host.app
      .getInfo()
      .then((info) => set(info.version))
      .catch(() => set('Version unavailable'));
  }, [host]);
  return <span className="text-meta font-normal text-muted-foreground">{version}</span>;
}

const UPDATE_CHANNEL_OPTIONS: { id: UpdateChannel; label: string }[] = [
  { id: 'stable', label: 'Stable' },
  { id: 'prerelease', label: 'Pre-release (RC)' },
];

export function GeneralPane({ port }: { port: number }) {
  const general = useSettingsStore((s) => s.general);
  const patchGeneral = useSettingsStore((s) => s.patchGeneral);
  const [channelError, setChannelError] = useState<string | null>(null);

  function handleUpdateChannelSelect(updateChannel: UpdateChannel) {
    setChannelError(null);
    updateGeneralSettings(port, { updateChannel })
      .then(() => {
        patchGeneral({ updateChannel });
        recheckAppUpdate();
      })
      .catch((err: unknown) => {
        console.warn('[settings/GeneralPane]', err);
        setChannelError(saveErrorMessage(err));
      });
  }

  return (
    <div data-testid="settings-pane-general" className="flex flex-col">
      <section className="flex flex-col gap-1 border-t border-border py-5 first:border-t-0 first:pt-0 [&:not(:has(button))]:hidden">
        <h3 className="text-sm font-semibold text-foreground">Appearance</h3>
        <AppearanceControls />
      </section>

      <section className="flex flex-col gap-1 border-t border-border py-5 first:border-t-0 first:pt-0 [&:not(:has(button))]:hidden">
        <h3 className="text-sm font-semibold text-foreground">
          Updates <Version />
        </h3>
        <PickerRow
          label="Channel"
          description="Pre-release gets new versions earlier, before they are fully tested."
          error={channelError}
          options={UPDATE_CHANNEL_OPTIONS}
          current={general.updateChannel}
          prefix="settings-updates-channel"
          onSelect={handleUpdateChannelSelect}
        />
      </section>
    </div>
  );
}
