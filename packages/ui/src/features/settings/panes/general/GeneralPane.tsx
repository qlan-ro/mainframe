import { useState } from 'react';
import { HistoryCleanup } from './HistoryCleanup';
import type { UpdateChannel } from '@qlan-ro/mainframe-types';
import { recheckAppUpdate } from '../../../../store/app-update';
import { useSettingsStore } from '../../../../store/settings';
import { updateGeneralSettings } from '../../../../lib/api/settings';
import { SettingsWorker } from '../../SettingsWorker';
import { HistoryReleaseSettings } from './HistoryReleaseSettings';
import { IdleCompactionSettings } from './IdleCompactionSettings';
import { AppearanceControls } from './AppearanceControls';
import { LinkSettings } from './LinkSettings';
import { PickerRow } from '../shared/PickerRow';
import { saveErrorMessage } from '../shared/SaveError';
import { WorktreeDirectorySettings } from './WorktreeDirectorySettings';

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
      <section className="flex flex-col gap-1 border-t border-border py-5 first:border-t-0 first:pt-0">
        <h3 className="text-sm font-semibold text-foreground">Appearance</h3>
        <AppearanceControls />
      </section>

      <LinkSettings />

      <div className="border-t border-border py-5 empty:hidden">
        <SettingsWorker />
      </div>
      <WorktreeDirectorySettings port={port} />

      <section className="flex flex-col gap-1 border-t border-border py-5">
        <h3 className="text-sm font-semibold text-foreground">Chats</h3>
        <IdleCompactionSettings port={port} />
        <HistoryReleaseSettings port={port} />
      </section>
      <HistoryCleanup port={port} />

      <section className="flex flex-col gap-1 border-t border-border py-5 first:border-t-0 first:pt-0">
        <h3 className="text-sm font-semibold text-foreground">Updates</h3>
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
