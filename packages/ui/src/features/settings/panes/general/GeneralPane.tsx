import { useEffect, useState } from 'react';
import { useHost } from '@/lib/host';
import { AppearanceControls } from './AppearanceControls';
import { UpdateChannelRow } from './UpdateChannelRow';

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

/** Everything here belongs to this computer, so it works while the active worker is offline. */
export function GeneralPane() {
  return (
    <div data-testid="settings-pane-general" className="flex flex-col">
      <section className="flex flex-col gap-1 border-t border-border py-5 first:border-t-0 first:pt-0 [&:not(:has(button))]:hidden">
        <h3 className="text-label font-medium text-muted-foreground">Appearance</h3>
        <AppearanceControls />
      </section>

      <section className="flex flex-col gap-1 border-t border-border py-5 first:border-t-0 first:pt-0 [&:not(:has(button))]:hidden">
        <h3 className="text-label font-medium text-muted-foreground">
          Updates <Version />
        </h3>
        <UpdateChannelRow />
      </section>
    </div>
  );
}
