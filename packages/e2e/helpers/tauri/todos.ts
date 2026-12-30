import { daemonFetch } from '../../fixtures/daemon.js';

/** A task made behind the app's back. */
export async function seedTask(projectId: string, title: string): Promise<void> {
  const res = await daemonFetch('/api/plugins/todos/todos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId, title }),
  });
  if (!res.ok) throw new Error(`seedTask failed (${res.status} ${await res.text()})`);
}
