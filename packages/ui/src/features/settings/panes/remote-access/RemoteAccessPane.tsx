import { ActivePortTunnelsSection } from './ActivePortTunnelsSection';
import { DevicesSection } from './DevicesSection';
import { PairingSection } from './PairingSection';
import { TunnelControl } from './TunnelControl';
import { useTunnelStatus } from './use-tunnel-status';

interface RemoteAccessPaneProps {
  port: number;
}

export function RemoteAccessPane({ port }: RemoteAccessPaneProps): React.ReactElement {
  const tunnel = useTunnelStatus(port);

  return (
    <div data-testid="settings-pane-remote-access" className="flex flex-col gap-6">
      <TunnelControl tunnel={tunnel} port={port} />
      {tunnel.verified && <PairingSection port={port} />}
      <DevicesSection port={port} />
      <ActivePortTunnelsSection port={port} />
    </div>
  );
}
