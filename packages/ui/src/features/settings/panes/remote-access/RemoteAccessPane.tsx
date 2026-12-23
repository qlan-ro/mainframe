import { SettingsSection } from '../shared/SettingsSection';
import { ActivePortTunnelsSection } from './ActivePortTunnelsSection';
import { DevicesSection } from './DevicesSection';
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
  if (loadFailed) return 'Pairing is off because the tunnel could not be loaded.';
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
  const tunnel = useTunnelStatus(port);

  return (
    <div data-testid="settings-pane-remote-access">
      <SettingsSection
        title="Tunnel"
        description="Use Mainframe from your phone. Paired devices reach this computer through a Cloudflare tunnel."
      >
        <TunnelControl tunnel={tunnel} port={port} />
      </SettingsSection>
      <SettingsSection title="Devices">
        <PairingSection port={port} offReason={pairingOffReason(tunnel)} />
        <DevicesSection port={port} />
      </SettingsSection>
      <ActivePortTunnelsSection port={port} />
    </div>
  );
}
