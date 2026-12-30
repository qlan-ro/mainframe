import { useState } from 'react';
import { MonitorSmartphoneIcon } from 'lucide-react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { UnverifiedPeer } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { Button } from '@/components/ui/button';
import { TrustDeviceDialog } from './TrustDeviceDialog';
import type { DeviceTrust } from './use-waiting-devices';

interface MemberDevicesProps {
  member: Pick<CloudMember, 'id' | 'membershipId' | 'name'>;
  devices: DeviceTrust;
}

function reason({ trusted, sourceId }: UnverifiedPeer, name: string) {
  if (trusted) return `${name} has to compare a code with you before opening your session.`;
  if (sourceId === null) return `${name}’s new device can’t receive the session you handed over until you trust it.`;
  return `${name}’s new device can’t open your shared session until you trust it.`;
}

type WaitingDeviceProps = Pick<DeviceTrust, 'trust'> & { peer: UnverifiedPeer; name: string };

function WaitingDevice({ peer, name, trust }: WaitingDeviceProps) {
  const [checking, setChecking] = useState(false);
  return (
    <div
      role="status"
      data-testid={`device-waiting-${peer.membershipId}`}
      className="flex items-center gap-2.5 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm"
    >
      <MonitorSmartphoneIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p className="min-w-0 flex-1 wrap-anywhere">{reason(peer, name)}</p>
      <Button
        type="button"
        size="xs"
        variant="outline"
        data-testid={`device-check-${peer.membershipId}`}
        onClick={() => setChecking(true)}
      >
        {peer.trusted ? 'Show code…' : 'Check device…'}
      </Button>
      {checking && (
        <TrustDeviceDialog
          name={name}
          code={peer.code}
          trusted={peer.trusted}
          onTrust={() => trust(peer)}
          onClose={() => setChecking(false)}
        />
      )}
    </div>
  );
}

/** One line per new device of a member. Every one is listed, so a wrong device can't hide the right one. */
export function MemberDevices({ member, devices }: MemberDevicesProps) {
  return devices.waiting
    .filter((peer) => peer.membershipId === member.membershipId && peer.userId === member.id)
    .map((peer) => <WaitingDevice key={peer.publicKey} peer={peer} name={member.name} trust={devices.trust} />);
}
