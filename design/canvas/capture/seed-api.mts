import { daemonFetch } from '../../../packages/e2e/fixtures/daemon.js';
import type { BotDirectory, BotFace } from '../../../packages/types/src/index.js';

export async function api<T>(method: string, route: string, body?: unknown): Promise<T> {
  const res = await daemonFetch(route, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${route} failed (${res.status} ${await res.text()})`);
  return ((await res.json()) as { data: T }).data;
}

// The first directory read creates the coordinator, so concurrent reads can swap the projects' faces.
export async function seedCoordinatorFace(projectId: string, face: BotFace) {
  const path = `/api/projects/${projectId}/bots`;
  const { bots } = await api<BotDirectory>('GET', path);
  const lead = bots.find((bot) => bot.coordinator);
  if (!lead) throw new Error(`Missing coordinator for ${projectId}`);
  if (lead.face !== face) await api('PUT', `${path}/${lead.id}/face`, { face });
}
