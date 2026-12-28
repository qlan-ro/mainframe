import type { TaskKey, TaskSessionLink, ImportTaskSessionsResponse } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { apiBase, request } from '@/lib/api/http';
import { guardedLocalStorage as storage } from '@/lib/guarded-storage';

const name = 'mf-task-sessions';
type Project = { id: string; membershipId: string };
type Legacy = { state: { sessions: Record<string, string[]> } };
function read(): Legacy | undefined {
  const raw = storage.getItem(name);
  return raw ? JSON.parse(raw) : undefined;
}

function convert(id: string, projects: readonly Project[]): TaskKey | undefined {
  if (id.startsWith('today:')) return id as TaskKey;
  if (!id.startsWith('issue:')) return `todo:${id}`;
  const [, seat, issue] = id.split(':');
  const project = projects.find((p) => p.membershipId === seat);
  return project && issue ? `issue:${project.id}:${issue}` : undefined;
}

export async function importTaskSessions(port: number, projects: readonly Project[] = []) {
  const current = read();
  if (!current) return false;
  const worker = getActiveDaemon().id;
  const links: TaskSessionLink[] = [];
  const completed: string[] = [];
  for (const [key, ids] of Object.entries(current.state.sessions)) {
    const [owner, id] = JSON.parse(key);
    if (owner !== worker) continue;
    const taskKey = convert(id, projects);
    if (!taskKey) continue;
    for (const chatId of ids) links.push({ chatId, taskKey });
    completed.push(key);
  }
  if (!links.length) return false;
  for (let i = 0; i < links.length; i += 500) {
    if (getActiveDaemon().id !== worker) return false;
    await request<ImportTaskSessionsResponse>('POST', apiBase(port) + '/api/task-sessions/import', {
      links: links.slice(i, i + 500),
    });
  }
  const latest = read();
  if (latest) {
    for (const key of completed) delete latest.state.sessions[key];
    if (Object.keys(latest.state.sessions).length) storage.setItem(name, JSON.stringify(latest));
    else storage.removeItem(name);
  }
  return worker === getActiveDaemon().id;
}
