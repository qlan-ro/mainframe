import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';

const NAMED = 3;

/** Who can use a worker, in one line. Only the owner is told the names. */
export function audience(worker: CloudWorker, members: readonly CloudMember[], me: string) {
  const granted = worker.grantedMembershipIds;
  if (!granted) return 'You can use it';
  const allowed = members.filter((m) => granted.includes(m.membershipId));
  if (!allowed.length) return 'Nobody can use it yet';
  if (worker.projectWide && allowed.length === members.length) return 'Everyone in this project';
  const others = allowed.filter((m) => m.membershipId !== me).map((m) => m.name);
  const names = allowed.length > others.length ? ['You', ...others] : others;
  if (names.length === 1) return names[0] === 'You' ? 'Only you' : `Only ${names[0]}`;
  if (names.length > NAMED) return `${names[0]} and ${names.length - 1} others`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
