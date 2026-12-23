import { daemonFetch } from '../../fixtures/daemon.js';

async function send(route: string, method: 'POST' | 'PATCH', body: unknown): Promise<Response> {
  const res = await daemonFetch(route, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${route} failed (${res.status} ${await res.text()})`);
  return res;
}

/** A chat made behind the app's back: nothing on the page is clicked or waited for. */
export async function seedChat(projectId: string, title?: string): Promise<string> {
  const res = await send('/api/chats', 'POST', { projectId, adapterId: 'mock-cli', permissionMode: 'default' });
  const { data } = (await res.json()) as { data: { id: string } };
  if (title) await renameChat(data.id, title);
  return data.id;
}

/** How the tasks `parentId` delegated stand, by the daemon. */
export async function delegatedStatuses(parentId: string): Promise<(string | undefined)[]> {
  const res = await daemonFetch(`/api/chats?descendants=${parentId}`);
  const { data } = (await res.json()) as { data: { id: string; delegation?: { status: string } }[] };
  return data.filter(({ id }) => id !== parentId).map(({ delegation }) => delegation?.status);
}

export const renameChat = (id: string, title: string) => send(`/api/chats/${id}/title`, 'PATCH', { title });

export const pinChat = (id: string) => send(`/api/chats/${id}/pinned`, 'PATCH', { pinned: true });

export const enableWorktree = (id: string, branchName: string) =>
  send(`/api/chats/${id}/enable-worktree`, 'POST', { baseBranch: 'main', branchName });
