import { workerInSentence } from '@/lib/daemon/local-target';
import { MonitorSmartphoneIcon, Trash2Icon } from 'lucide-react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import type { TrustedPeer } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useCloudAccount } from '@/features/cloud/account';
import { relayDevice } from '@/features/cloud/relay-device';
import { useDaemonRegistry } from '@/features/daemon/use-daemon-registry';
import { StateRow } from '@/features/shared/StateRow';
import { requestConfirm } from '@/lib/confirm-bridge';
import { askBeside } from '../shared/ask-beside';
import { SectionHeader } from '@/components/ui/section-header';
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

function DeviceRow({ device, removed }: { device: Device; removed: () => void }) {
  const { worker, peers, owner } = device;
  const peer = peers[0]!;
  const id = `trusted-device-${worker.id}-${peer.publicKey}`;
  const details = [
    owner.projects.join(', '),
    `Trusted ${day.format(new Date(peer.trustedAt))}`,
    `On ${workerInSentence(worker.label)}`,
  ];
  return (
    <AccountRow
      data-testid={id}
      icon={<MonitorSmartphoneIcon />}
      title={titleOf(owner)}
      description={details.filter(Boolean).join(' · ')}
    >
      <RowMenu testId={`${id}-menu`} about={titleOf(owner)}>
        {worker.kind === 'local' ? (
          <DropdownMenuItem
            variant="destructive"
            data-testid={`${id}-remove`}
            onSelect={(event) => void askRemove(device, askBeside(event)).then((gone) => gone && removed())}
          >
            <Trash2Icon />
            Remove…
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem disabledReason={`Only possible in Mainframe on ${workerInSentence(worker.label)}.`}>
            <Trash2Icon />
            Remove…
          </DropdownMenuItem>
        )}
      </RowMenu>
    </AccountRow>
  );
}

function askRemove({ peers, owner, worker }: Device, anchor: HTMLElement) {
  const name = owner.name ?? 'this person';
  return requestConfirm({
    anchor,
    worker: null,
    title: 'Remove trusted device?',
    name: titleOf(owner),
    body: `Everything it has open from ${workerInSentence(worker.label)} closes at once. To open something again, ${name} has to compare codes with you again. Their other devices stay trusted.`,
    action: () => Promise.all(peers.map((peer) => relayDevice.distrust(peer))),
    confirmLabel: 'Remove device',
    pendingLabel: 'Removing…',
    destructive: true,
    testid: 'trusted-device-remove',
  });
}

function Status({ loading, failed, retry }: { loading: boolean; failed: readonly DaemonMeta[]; retry: () => void }) {
  if (loading)
    return (
      <StateRow state="loading" message="Loading devices…" onRetry={retry} testId="trusted-devices-loading-retry" />
    );
  if (!failed.length) return null;
  const names = failed.map(({ label }) => workerInSentence(label)).join(', ');
  return (
    <div data-testid="trusted-devices-failed">
      <StateRow
        state="failed"
        message={`Couldn’t read the devices on ${names}`}
        reason="no answer"
        onRetry={retry}
        testId="trusted-devices-retry"
      />
    </div>
  );
}

/** Other people's devices that open what this person shares, and the way to end that. */
export function TrustedDevices() {
  const signedIn = useCloudAccount((s) => !!s.account);
  const { daemons } = useDaemonRegistry();
  const { lists, reload } = useTrustedDevices(daemons);
  const found = lists.flatMap(({ worker, peers = [] }) => devicesOn(worker, peers));
  const known = useKnownMembers(found.length > 0);

  const failed = lists.filter((l) => l.failed).map(({ worker }) => worker);
  if (!found.length && !(signedIn && failed.length)) return null;
  const loading = lists.some((l) => !l.peers && !l.failed);
  const devices = found.map((device) => ({ ...device, owner: deviceOwner(known, device.peers) }));
  return (
    <section aria-labelledby="trusted-devices" className="flex flex-col gap-1 border-t border-border py-5">
      <div>
        <SectionHeader className="p-0">
          <span id="trusted-devices">Trusted devices</span>
        </SectionHeader>
        <p className="mt-0.5 text-meta text-muted-foreground">Other people’s devices that can open what you share.</p>
      </div>
      <div>
        {devices.map((device) => (
          <DeviceRow key={device.key} device={device} removed={reload} />
        ))}
        <Status loading={loading} failed={failed} retry={reload} />
      </div>
    </section>
  );
}
