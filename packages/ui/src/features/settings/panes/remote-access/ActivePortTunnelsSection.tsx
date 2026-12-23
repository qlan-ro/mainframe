/**
 * Active port tunnels (#279) — the global kill switch for the in-chat chips.
 *
 * The chips alone leave gaps: the owning chat can be archived while the scope
 * stays alive, another client on a shared daemon can open a tunnel into this
 * machine, and local-daemon chips deliberately say nothing about tunnels. So
 * this list renders regardless of daemon locality, and reads the same store the
 * chips do — no second fetch path.
 */
import { useCallback } from 'react';
import { Unplug } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { mfToast } from '@/lib/toast';
import { stopPortTunnel } from '@/lib/api/tunnel-ports';
import { SettingRow } from '../shared/SettingRow';
import { SettingsSection } from '../shared/SettingsSection';
import { usePortTunnelList, type PortTunnelListEntry } from '@/store/port-tunnels';

interface ActivePortTunnelsSectionProps {
  port: number;
}

export function ActivePortTunnelsSection({ port }: ActivePortTunnelsSectionProps): React.ReactElement | null {
  const tunnels = usePortTunnelList();

  const handleStop = useCallback(
    (tunnelPort: number) => {
      // The row clears on the daemon's `stopped` event, never optimistically —
      // a failed stop must not hide a tunnel that is still public.
      stopPortTunnel(port, tunnelPort).catch((err: unknown) => {
        mfToast.error(`Couldn’t stop the tunnel on port ${tunnelPort}`, {
          description: err instanceof Error ? err.message : String(err),
        });
      });
    },
    [port],
  );

  if (tunnels.length === 0) return null;

  return (
    <SettingsSection title="Active port tunnels" testId="settings-remote-access-port-tunnels-section">
      <div>
        {tunnels.map((tunnel) => (
          <PortTunnelRow key={tunnel.port} tunnel={tunnel} onStop={handleStop} />
        ))}
      </div>
    </SettingsSection>
  );
}

function PortTunnelRow({
  tunnel,
  onStop,
}: {
  tunnel: PortTunnelListEntry;
  onStop: (port: number) => void;
}): React.ReactElement {
  const detail = tunnel.url ?? (tunnel.state === 'error' ? (tunnel.error ?? 'Failed') : 'Starting…');

  return (
    <SettingRow label={`Port ${tunnel.port}`} description={<span className="break-all">{detail}</span>}>
      <Hint label="Stop tunnel">
        <Button
          variant="ghost"
          size="icon-sm"
          data-testid={`remote-access-port-tunnel-stop-${tunnel.port}`}
          onClick={() => onStop(tunnel.port)}
          aria-label="Stop tunnel"
          className="shrink-0 text-muted-foreground hover:text-destructive"
        >
          <Unplug />
        </Button>
      </Hint>
    </SettingRow>
  );
}
