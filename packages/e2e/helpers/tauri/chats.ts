import { daemonFetch } from '../../fixtures/daemon.js';

/** How the tasks `parentId` delegated stand, by the daemon. */
export async function delegatedStatuses(parentId: string): Promise<(string | undefined)[]> {
  const res = await daemonFetch(`/api/chats?descendants=${parentId}`);
  const { data } = (await res.json()) as { data: { id: string; delegation?: { status: string } }[] };
  return data.filter(({ id }) => id !== parentId).map(({ delegation }) => delegation?.status);
}
