import { useEffect, useMemo } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import type { TrustedPeer } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { useCloudAccount } from '@/features/cloud/account';
import { rememberMembers, useKnownCloud, type KnownCloud } from '@/features/cloud/known';
import { relayDevice } from '@/features/cloud/relay-device';
import { createShelf, type ShelfSource } from '@/features/projects/page/shelf';
import { workerApi } from '@/features/projects/placement/worker-client';

const shelf = createShelf<TrustedPeer[]>();

const sourceOf = ({ id, kind }: DaemonMeta): ShelfSource<TrustedPeer[]> => ({
  key: id,
  load: kind === 'local' ? relayDevice.trusted : async () => (await workerApi(id)).trustedDevices(),
});

/** Each worker keeps its own list, so all of them are asked. */
export function useTrustedDevices(daemons: readonly DaemonMeta[]) {
  const sources = useMemo(() => daemons.map(sourceOf), [daemons]);
  const { entries, reload } = shelf.useShelf(sources);
  return {
    lists: daemons.map((worker, i) => ({ worker, peers: entries[i]?.value, failed: entries[i]?.failed })),
    reload,
  };
}

export interface DeviceOwner {
  name?: string;
  /** The shared projects this person is in now. */
  projects: string[];
}

export function deviceOwner(known: KnownCloud | null, peers: readonly TrustedPeer[]): DeviceOwner {
  const found = (known?.projects ?? []).flatMap((project) => {
    const members = known?.members[project.membershipId]?.list ?? [];
    const member = members.find((m) => peers.some((p) => m.membershipId === p.membershipId || m.id === p.userId));
    return member ? [{ name: member.name, project: project.name }] : [];
  });
  return { name: found[0]?.name, projects: found.map(({ project }) => project) };
}

/** What this device knows about the people behind the devices, filled in for projects not opened yet. */
export function useKnownMembers(wanted: boolean) {
  const account = useCloudAccount((s) => s.account);
  const known = useKnownCloud((s) => s.known);
  const missing = JSON.stringify(
    (known?.projects ?? []).filter((p) => !known?.members[p.membershipId]).map((p) => [p.id, p.membershipId]),
  );
  useEffect(() => {
    if (!account || !wanted) return;
    for (const [projectId, membershipId] of JSON.parse(missing) as [string, string][])
      void account.api.members(projectId).then(
        (members) => !account.signal.aborted && rememberMembers(membershipId, members),
        (error: unknown) => console.warn('[account/devices] could not read the project members', error),
      );
  }, [account, wanted, missing]);
  return known;
}
