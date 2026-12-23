/** Takes trust back from devices whose membership ended, so a person who joins again is listed once. */
import { useKnownCloud, type KnownCloud } from './known';
import { relayDevice } from './relay-device';

/** The memberships known to have ended: of everyone in a project that is gone, and of members who left one. */
export function endedMemberships(before: KnownCloud | null, now: KnownCloud | null): string[] {
  if (!before || !now || before.profile.id !== now.profile.id) return [];
  return before.projects.flatMap((old) => {
    const had = before.members[old.membershipId]?.list ?? [];
    const project = now.projects.find(({ id }) => id === old.id);
    const has = project ? now.members[project.membershipId]?.list : [];
    // An unread list says nothing about who is still in the project.
    return has ? had.map((m) => m.membershipId).filter((id) => !has.some((m) => m.membershipId === id)) : [];
  });
}

async function distrust(ended: readonly string[]) {
  const peers = (await relayDevice.trusted()).filter(({ membershipId }) => ended.includes(membershipId));
  await Promise.all(peers.map((peer) => relayDevice.distrust(peer)));
}

export function followEndedTrust(): () => void {
  return useKnownCloud.subscribe(({ known }, prior) => {
    const ended = known === prior.known ? [] : endedMemberships(prior.known, known);
    if (ended.length)
      distrust(ended).catch((error: unknown) => console.warn('[cloud/trust] could not drop ended trust', error));
  });
}
