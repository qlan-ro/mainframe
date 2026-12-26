import { useEffect, useState } from 'react';
import { useHost } from '@/lib/host';
import { AppearanceControls } from './AppearanceControls';
import { SettingRow } from '../shared/SettingRow';
import { UpdateChannelRow } from './UpdateChannelRow';

function Version() {
  const host = useHost();
  const [version, set] = useState('');
  useEffect(() => {
    void host.app
      .getInfo()
      .then((info) => set(info.version))
      .catch(() => set('Unavailable'));
  }, [host]);
  return (
    <SettingRow label="Version" keywords="updates about">
      <span className="text-body text-muted-foreground">{version}</span>
    </SettingRow>
  );
}

/** Everything here belongs to this computer, so it works while the active worker is offline. */
export function GeneralPane() {
  return (
    <div data-testid="settings-pane-general" className="flex flex-col">
      <section className="flex flex-col gap-1 pb-5 [section:has([data-setting-row])~&]:border-t [section:has([data-setting-row])~&]:pt-5 [&:not(:has([data-setting-row]))]:hidden">
        <h3 className="text-label font-medium text-muted-foreground">Appearance</h3>
        <AppearanceControls />
      </section>

      <section className="flex flex-col gap-1 pb-5 [section:has([data-setting-row])~&]:border-t [section:has([data-setting-row])~&]:pt-5 [&:not(:has([data-setting-row]))]:hidden">
        <h3 className="text-label font-medium text-muted-foreground">Updates</h3>
        <Version />
        <UpdateChannelRow />
      </section>
    </div>
  );
}
