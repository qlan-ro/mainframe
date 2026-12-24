import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { MEMBER_LINK } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import { useSharedWork } from '../cloud/workspace';
import { useOffersStore } from './offers';

/** The members of the shared project a local one belongs to, once they are known. */
export function useMembers(localId: string): readonly CloudMember[] | undefined {
  const work = useSharedWork(localId);
  return useOffersStore((s) => (work?.project ? s.projects[work.project.id]?.members : undefined));
}

/** The person a chat of this project went to, while the project lists them. */
export function useHolder(localId: string, link: string): string | undefined {
  return useMembers(localId)?.find(({ membershipId }) => MEMBER_LINK + membershipId === link)?.name;
}
