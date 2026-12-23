/** One shared project can have a local copy on each of a person's workers. These find and make the others. */
import { useCloudAccount } from './account';
import { bindLocalProject, linkedSeats } from './workspace';

interface Copy {
  workerId: string;
  projectId: string;
}

function seatOf({ workerId, projectId }: Copy) {
  const { account } = useCloudAccount.getState();
  const seats = account ? linkedSeats(account) : [];
  const seat = seats.find((s) => s.workerId === workerId && s.localId === projectId);
  return account && seat && { account, seats, seat };
}

/** The copy on `workerId` of the shared project `copy` belongs to. */
export function linkedCopy(workerId: string, copy: Copy): string | undefined {
  const own = seatOf(copy);
  return own?.seats.find((s) => s.workerId === workerId && s.membershipId === own.seat.membershipId)?.localId;
}

/** Makes `localId` on `workerId` another copy of the shared project `copy` belongs to, if it is shared. */
export function linkCopy(workerId: string, copy: Copy, localId: string): void {
  const own = seatOf(copy);
  if (!own) return;
  const { projectId: id, membershipId } = own.seat;
  bindLocalProject(own.account, { id, membershipId }, localId, workerId);
}
