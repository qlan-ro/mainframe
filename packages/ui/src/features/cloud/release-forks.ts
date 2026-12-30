/**
 * Gives private forks of a lost project back to the person, as chats under
 * "No project". A worker can't tell by itself that access ended, so this device
 * tells each of them once Cloud's answer no longer has the membership.
 */
import { useEffect } from 'react';
import type { CloudWorkspace } from '@qlan-ro/mainframe-client-core/api/cloud';
import { ApiRequestError } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { workerApi } from '../projects/placement/worker-client';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';
import type { Account } from './account';
import { linkedSeats, useSharedWork, type LinkedSeat } from './workspace';

const keyOf = (profileId: string) => `mf:released-forks:${profileId}`;
const seatKey = ({ workerId, localId, membershipId }: LinkedSeat) => JSON.stringify([workerId, localId, membershipId]);
/** Asked now, or refused for good by a worker while the app runs. */
const settled = new Set<string>();

function released(profileId: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyOf(profileId)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((key) => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

/** Linked local projects whose membership Cloud no longer lists. One that is linked again under a new membership stays. */
function lostSeats(account: Account, { projects }: CloudWorkspace): LinkedSeat[] {
  const held = new Set(projects.map((p) => p.membershipId));
  const seats = linkedSeats(account);
  const live = seats.filter(({ membershipId }) => held.has(membershipId));
  const done = released(account.profile.id);
  return seats.filter(
    (seat) =>
      !held.has(seat.membershipId) &&
      !isWorkspace(seat.workerId) &&
      !live.some((l) => l.workerId === seat.workerId && l.localId === seat.localId) &&
      !done.includes(seatKey(seat)),
  );
}

async function release(profileId: string, seat: LinkedSeat) {
  const key = seatKey(seat);
  settled.add(key);
  try {
    await (await workerApi(seat.workerId)).releaseForks(seat.localId);
    localStorage.setItem(keyOf(profileId), JSON.stringify([...released(profileId), key]));
  } catch (error) {
    if (!(error instanceof ApiRequestError && error.status < 500)) settled.delete(key);
    console.warn('[cloud/forks] could not release the forks of a lost project', error);
  }
}

/** Tries again with every answer from Cloud, on the workers that are online by then. */
export function ReleaseForks() {
  const work = useSharedWork();
  const account = work?.account;
  const snapshot = work?.snapshot;
  useEffect(() => {
    if (!account || !snapshot) return;
    const { workers } = useWorkerSessions.getState();
    for (const seat of lostSeats(account, snapshot)) {
      const online = seat.workerId === getActiveDaemon().id || workers[seat.workerId]?.online;
      if (online && !settled.has(seatKey(seat))) void release(account.profile.id, seat);
    }
  }, [account, snapshot]);
  return null;
}
