import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';

export function memberName(members: CloudMember[], id: string) {
  return members.find((member) => member.membershipId === id)?.name ?? 'Former member';
}
