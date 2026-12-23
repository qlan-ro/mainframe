import { useState } from 'react';
import { MonitorSmartphoneIcon, Trash2Icon } from 'lucide-react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import type { TrustedPeer } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useCloudAccount } from '@/features/cloud/account';
import { relayDevice } from '@/features/cloud/relay-device';
import { useDaemonRegistry } from '@/features/daemon/use-daemon-registry';
import { ConfirmDialog } from '@/features/projects/settings/ConfirmDialog';
import { AccountRow, RowMenu } from './AccountRow';
import { deviceOwner, useKnownMembers, useTrustedDevices, type DeviceOwner } from './use-trusted-devices';

interface Device {
  worker: DaemonMeta;
  /** The device under each membership of its owner, newest first. */
  peers: readonly TrustedPeer[];
  owner: DeviceOwner;
}

/** Trust is kept per membership, so somebody who joined twice has the same device there twice. */
function devicesOn(worker: DaemonMeta, trusted: readonly TrustedPeer[]) {
  const byDevice = new Map<string, TrustedPeer[]>();
  for (const peer of trusted) {
    const key = JSON.stringify([peer.userId, peer.publicKey]);
    byDevice.set(key, [...(byDevice.get(key) ?? []), peer]);
  }
  return [...byDevice].map(([key, peers]) => ({
    key: `${worker.id}:${key}`,
    worker,
    peers: peers.sort((a, b) => b.trustedAt.localeCompare(a.trustedAt)),
  }));
}

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const titleOf = ({ name }: DeviceOwner) => (name ? `${name}’s device` : 'Unknown person’s device');

function DeviceRow({ device, remove }: { device: Device; remove: () => void }) {
  const { worker, peers, owner } = device;
  const peer = peers[0]!;
  const id = `trusted-device-${worker.id}-${peer.publicKey}`;
  const details = [owner.projects.join(', '), `Trusted ${day.format(new Date(peer.trustedAt))}`, `On ${worker.label}`];
  return (
    <AccountRow
      data-testid={id}
      icon={<MonitorSmartphoneIcon />}
      title={titleOf(owner)}
      description={details.filter(Boolean).join(' · ')}
    >
      <RowMenu testId={`${id}-menu`} about={titleOf(owner)}>
        {worker.kind === 'local' ? (
          <DropdownMenuItem variant="destructive" data-testid={`${id}-remove`} onSelect={remove}>
            <Trash2Icon />
            Remove…
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem disabled className="flex-col items-start gap-0.5 data-disabled:opacity-100">
            <span className="opacity-50">Remove…</span>
            <span className="text-xs text-muted-foreground">Only possible in Mainframe on {worker.label}.</span>
          </DropdownMenuItem>
        )}
      </RowMenu>
    </AccountRow>
  );
}

function RemoveDevice({ device, removed, close }: { device: Device; removed: () => void; close: () => void }) {
  const { peers, owner, worker } = device;
  const name = owner.name ?? 'this person';
  return (
    <ConfirmDialog
      title={`Remove ${titleOf(owner)}?`}
      action="Remove"
      testId="trusted-device-remove"
      confirm={async () => {
        await Promise.all(peers.map((peer) => relayDevice.distrust(peer)));
        removed();
      }}
      close={close}
    >
      Everything it has open from {worker.label} closes at once. To open something again, {name} has to compare codes
      with you again. Their other devices stay trusted.
    </ConfirmDialog>
  );
}

function Status({ loading, failed, retry }: { loading: boolean; failed: readonly DaemonMeta[]; retry: () => void }) {
  if (loading)
    return (
      <p role="status" className="py-2 text-meta text-muted-foreground">
        Loading devices…
      </p>
    );
  if (!failed.length) return null;
  const names = failed.map(({ label }) => label).join(', ');
  return (
    <p role="status" className="py-2 text-meta text-muted-foreground" data-testid="trusted-devices-failed">
      Couldn’t read the devices on {names}.{' '}
      <Button variant="link" size="xs" className="px-0" data-testid="trusted-devices-retry" onClick={retry}>
        Try again
      </Button>
    </p>
  );
}

/** Other people's devices that open what this person shares, and the way to end that. */
export function TrustedDevices() {
  const signedIn = useCloudAccount((s) => !!s.account);
  const { daemons } = useDaemonRegistry();
  const { lists, reload } = useTrustedDevices(daemons);
  const found = lists.flatMap(({ worker, peers = [] }) => devicesOn(worker, peers));
  const known = useKnownMembers(found.length > 0);
  const [removing, setRemoving] = useState<Device>();
  if (!signedIn && !found.length) return null;
  const failed = lists.filter((l) => l.failed).map(({ worker }) => worker);
  const loading = lists.some((l) => !l.peers && !l.failed);
  const devices = found.map((device) => ({ ...device, owner: deviceOwner(known, device.peers) }));
  return (
    <section aria-labelledby="trusted-devices" className="flex flex-col gap-1 border-t border-border py-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 id="trusted-devices" className="text-sm font-semibold text-foreground">
          Trusted devices
        </h3>
        <span className="text-meta text-muted-foreground">Other people’s, for what you share with them</span>
      </div>
      <div>
        {devices.map((device) => (
          <DeviceRow key={device.key} device={device} remove={() => setRemoving(device)} />
        ))}
        {!devices.length && !loading && !failed.length && (
          <p className="py-2 text-meta text-muted-foreground" data-testid="trusted-devices-empty">
            None yet. A device appears here once you confirm its code.
          </p>
        )}
        <Status loading={loading} failed={failed} retry={reload} />
      </div>
      {removing && <RemoveDevice device={removing} removed={reload} close={() => setRemoving(undefined)} />}
    </section>
  );
}
