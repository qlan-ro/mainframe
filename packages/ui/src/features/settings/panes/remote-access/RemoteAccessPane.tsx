import { SearchItem } from '../shared/SearchItem';
import { SettingsSection } from '../shared/SettingsSection';
import { ActivePortTunnelsSection } from './ActivePortTunnelsSection';
import { DevicesSection, useDevices } from './DevicesSection';
import { KeepAwake } from './KeepAwake';
import { PairingSection } from './PairingSection';
import { TunnelControl } from './TunnelControl';
import { usePairing } from './use-pairing';
import { useTunnelStatus } from './use-tunnel-status';

interface RemoteAccessPaneProps {
  port: number;
}

export function RemoteAccessPane({ port }: RemoteAccessPaneProps): React.ReactElement {
  const tunnel = useTunnelStatus(port);
  const devices = useDevices(port);
  const pairing = usePairing(port, tunnel, devices.load);
  // An unread list may hold devices, so the switch stays reachable.
  const known = devices.devices !== null || devices.loadFailed;
  const offerSwitch = tunnel.kept || devices.loadFailed || !!devices.devices?.length;
  const pair = <PairingSection key="pair" tunnel={tunnel} pairing={pairing} />;
  const control = (
    <TunnelControl key="tunnel" tunnel={tunnel} port={port} offerSwitch={known || tunnel.kept ? offerSwitch : null} />
  );

  return (
    <div data-testid="settings-pane-remote-access">
      <SettingsSection
        title="Connection"
        description="Use Mainframe from your phone. Paired devices reach this worker through a Cloudflare tunnel."
      >
        {known && !offerSwitch ? [pair, control] : [control, pair]}
        <KeepAwake />
      </SettingsSection>
      <SettingsSection title="Devices">
        <SearchItem words="Paired devices">
          <DevicesSection {...devices} />
        </SearchItem>
      </SettingsSection>
      <SearchItem words="Active port tunnels">
        <ActivePortTunnelsSection port={port} />
      </SearchItem>
    </div>
  );
}
