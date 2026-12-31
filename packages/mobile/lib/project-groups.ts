import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { placedName } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import type { Worker } from '../hooks/useWorkers';
import type { SharedProject } from './shared-bots/directory';
import type { Conversation, WorkerListing } from './worker-projects';

/** What a conversation is called away from its project's own list. */
export const placedTitle = ({ kind, title, projectId }: Conversation, project: string) =>
  kind === 'session' || projectId === NO_PROJECT ? title : placedName(title, project);

export type ProjectRow = { worker: Worker; conversation: Conversation };
export type ProjectGroup = {
  key: string;
  name: string;
  targets: { worker: Worker; projectId: string }[];
  rows: ProjectRow[];
  shared: SharedProject[];
  /** When the person pinned it. */
  pinnedAt?: string;
  hidden: boolean;
  /** When a session or a bot of it was last used. 0 when nothing listed was. */
  usedAt: number;
  /** A worker of this project may have older sessions than the rows show. */
  hasOlder: boolean;
};

const NOTHING: WorkerListing = { projects: [], bots: {}, sessions: [], hasOlder: false };
export const PERSONAL = 'personal';
export const OTHER = 'other';
const KINDS: Conversation['kind'][] = ['assistant', 'coordinator', 'bot', 'session'];

const fold = (name: string) => name.trim().toLocaleLowerCase();

/**
 * Two workers give the same project different ids. The same id, or the shared project both are copies of, always joins
 * them, and so does the same name unless one worker uses it twice. Joining only affects the list: a row always opens on its own worker.
 */
function groupKeys(workers: Worker[]) {
  const repeated = new Set<string>();
  for (const { listing } of workers) {
    const names = (listing?.projects ?? []).map(({ name }) => fold(name));
    names.filter((name, index) => names.indexOf(name) !== index).forEach((name) => repeated.add(name));
  }
  return ({ id, name }: { id: string; name: string }) => (repeated.has(fold(name)) ? `id:${id}` : `name:${fold(name)}`);
}

/** An answer can only be given where its worker is reachable. */
const waits = ({ worker, conversation }: ProjectRow) =>
  worker.state === 'connected' && conversation.status === 'needs-you';

function byKindThenRecency(a: ProjectRow, b: ProjectRow) {
  const [left, right] = [a.conversation, b.conversation];
  if (left.kind === 'session' && right.kind === 'session')
    return Number(waits(b)) - Number(waits(a)) || right.updatedAt - left.updatedAt;
  return KINDS.indexOf(left.kind) - KINDS.indexOf(right.kind);
}

/** One list by project across workers: the assistant and bots without a project, then what was used last, then sessions in no project. */
export function projectGroups(workers: Worker[], shared: SharedProject[] = []): ProjectGroup[] {
  const keyOf = groupKeys(workers);
  const groups = new Map<string, ProjectGroup>();
  const group = (key: string, name: string) => {
    const found: ProjectGroup = groups.get(key) ?? {
      key,
      name,
      targets: [],
      rows: [],
      shared: [],
      hidden: false,
      usedAt: 0,
      hasOlder: false,
    };
    groups.set(key, found);
    return found;
  };
  const keyById = new Map<string, string>();
  for (const worker of workers) {
    const { projects, bots, sessions, hasOlder } = worker.listing ?? NOTHING;
    const own = new Map(
      projects.map(({ id, name, cloudProjectId, pinnedAt, hidden = false }) => {
        const identity = cloudProjectId ?? id;
        const key = keyById.get(identity) ?? keyOf({ id: identity, name });
        keyById.set(identity, key);
        const target = group(key, name);
        // A pin on any of its workers counts, and one that shows it is enough to list it.
        target.pinnedAt ??= pinnedAt;
        target.hidden = hidden && (target.hidden || target.targets.length === 0);
        target.targets.push({ worker, projectId: id });
        return [id, target];
      }),
    );
    if (hasOlder) own.forEach((project) => (project.hasOlder = true));
    for (const session of sessions) {
      const project = own.get(session.projectId);
      if (project && session.kind === 'session') project.usedAt = Math.max(project.usedAt, session.updatedAt);
    }
    const conversations = Object.values(bots).flat();
    const listed = new Set(conversations.map(({ chatId }) => chatId));
    for (const conversation of [...conversations, ...sessions.filter(({ chatId }) => !listed.has(chatId))]) {
      const personal = conversation.projectId === NO_PROJECT && conversation.kind !== 'session';
      const target =
        own.get(conversation.projectId) ?? (personal ? group(PERSONAL, 'Personal') : group(OTHER, 'Other sessions'));
      target.rows.push({ worker, conversation });
    }
  }
  for (const entry of shared) {
    const key = keyById.get(entry.project.id) ?? `cloud:${entry.project.id}`;
    group(key, entry.project.name).shared.push(entry);
  }
  const place = ({ key }: ProjectGroup) => (key === PERSONAL ? 0 : key === OTHER ? 2 : 1);
  const ordered = [...groups.values()].sort(
    (a, b) => place(a) - place(b) || b.usedAt - a.usedAt || a.name.localeCompare(b.name),
  );
  for (const { rows } of ordered) rows.sort(byKindThenRecency);
  return ordered;
}

/** What is personal, then pinned projects in the order of their pins, then the rest, with the hidden ones apart. */
export function placedGroups(groups: ProjectGroup[]) {
  const rank = ({ key, pinnedAt }: ProjectGroup) => (key === PERSONAL ? 0 : pinnedAt ? 1 : 2);
  const listed = groups.filter(({ hidden }) => !hidden);
  return {
    listed: listed.sort((a, b) => rank(a) - rank(b) || (a.pinnedAt ?? '').localeCompare(b.pinnedAt ?? '')),
    hidden: groups.filter(({ hidden }) => hidden),
  };
}

function workerOf(item: ProjectRow | SharedBot) {
  if ('workerId' in item) return { title: item.name, id: item.workerId, label: item.workerName || item.workerId };
  const { server } = item.worker;
  return { title: item.conversation.title, id: server.workerId ?? server.id, label: server.label };
}

export function projectWorker(group: ProjectGroup, item: ProjectRow | SharedBot) {
  const { title, id, label } = workerOf(item);
  const shared = group.shared.flatMap((entry) => [...entry.bots, ...entry.removed]);
  let duplicate = false;
  for (const other of [...group.rows, ...shared]) {
    const peer = workerOf(other);
    if (peer.title !== title || peer.id === id) continue;
    if (peer.label === label) return id;
    duplicate = true;
  }
  return duplicate ? label : undefined;
}
