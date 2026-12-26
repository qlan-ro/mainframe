import { SearchItem } from '../shared/SearchItem';
import { useCallback, useState } from 'react';
import { SettingsSection } from '../shared/SettingsSection';
import { ActivePortTunnelsSection } from './ActivePortTunnelsSection';
import { DevicesSection } from './DevicesSection';
import { KeepAwake } from './KeepAwake';
import { PairingSection } from './PairingSection';
import { TunnelControl } from './TunnelControl';
import { useTunnelStatus, type UseTunnelStatusResult } from './use-tunnel-status';

interface RemoteAccessPaneProps {
  port: number;
}

/** Why a device cannot be paired now, or null when it can: it reaches the daemon only through a
 *  working tunnel. */
function pairingOffReason({ loading, loadFailed, state }: UseTunnelStatusResult): string | null {
  if (loading) return 'Checking the tunnel…';
  if (loadFailed) return 'Pairing is off because the tunnel couldn’t be loaded.';
  switch (state) {
    case 'ready':
      return null;
    case 'starting':
    case 'verifying':
      return 'You can pair a device when the tunnel is ready.';
    case 'unreachable':
      return 'Pairing is off until the tunnel address can be reached.';
    case 'idle':
    case 'error':
      return 'Start a tunnel to pair a device.';
  }
}

export function RemoteAccessPane({ port }: RemoteAccessPaneProps): React.ReactElement {
  const [revision, setRevision] = useState(0);
  const paired = useCallback(() => setRevision((n) => n + 1), []);
  const tunnel = useTunnelStatus(port);

  return (
    <div data-testid="settings-pane-remote-access">
      <SettingsSection
        title="Connection"
        description="Use Mainframe from your phone. Paired devices reach this worker through a Cloudflare tunnel."
      >
        <TunnelControl tunnel={tunnel} port={port} />
        <KeepAwake />
      </SettingsSection>
      <SettingsSection title="Devices">
        <PairingSection
          key={tunnel.url ?? 'off'}
          address={tunnel.url}
          onPaired={paired}
          port={port}
          offReason={pairingOffReason(tunnel)}
        />
        <SearchItem words="Paired devices">
          <DevicesSection key={revision} port={port} />
        </SearchItem>
      </SettingsSection>
      <SearchItem words="Active port tunnels">
        <ActivePortTunnelsSection port={port} />
      </SearchItem>
    </div>
  );
}
