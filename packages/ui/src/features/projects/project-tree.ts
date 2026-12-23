/** The sidebar's project list as data: which projects show, in what order, and which chats each one lists. */
import type { Project, ProjectBot } from '@qlan-ro/mainframe-types';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import type { SessionGroupResult } from '../sessions/view-model/group-sessions';
import { sessionStatus } from '../sessions/view-model/session-status';

/** The No project group shares its id with Home, which is what a click on it opens. */
export const NO_PROJECT = MY_WORK;

export type ChatState = 'needs-you' | 'running' | 'unread' | 'idle';

interface RowBase {
  key: string;
  title: string;
  state: ChatState;
  /** Its worker can't be reached. */
  offline: boolean;
}
export interface SessionTreeRow extends RowBase {
  kind: 'session';
  item: SessionItem;
  depth: 0 | 1 | 2;
  /** Set when the chat is one of the person's own bots. */
  bot?: ProjectBot;
}
/** A chat that isn't in the active worker's session list. It brings its own way to open. */
export interface LinkedTreeRow extends RowBase {
  kind: 'linked';
  updatedAt: number;
  /** Whose chat it is, unless it is the person's own. */
  person?: string;
  open: () => void;
}
export type ChatRow = SessionTreeRow | LinkedTreeRow;

export interface ProjectSummary {
  state: Exclude<ChatState, 'idle'>;
  count: number;
  first: ChatRow;
}

export interface ProjectGroup {
  id: string;
  /** Absent for No project. */
  project?: Project;
  pinned: boolean;
  folded: boolean;
  /** Its own page is open. */
  open: boolean;
  /** The open chat, while the group doesn't list it. */
  current?: SessionTreeRow;
  summary?: ProjectSummary;
  rows: ChatRow[];
  empty: boolean;
}

export interface TreePrefs {
  folded: Readonly<Record<string, boolean>>;
  pinnedProjects: readonly string[];
  hiddenProjects: readonly string[];
  activityInFolded: boolean;
}

export interface TreeInput {
  projects: readonly Project[];
  groups: readonly SessionGroupResult[];
  /** Each project's bots, as far as they are loaded. */
  bots: ReadonlyMap<string, readonly ProjectBot[]>;
  /** Chats from anywhere but the active worker, by project. */
  linked: ReadonlyMap<string, readonly LinkedTreeRow[]>;
  prefs: TreePrefs;
  isUnread: (item: SessionItem) => boolean;
  isOffline: (item: SessionItem) => boolean;
  /** The open chat. */
  active?: string;
  /** A row opened from a folded project. It stays while its chat is open. */
  held?: string;
  /** Linked chats join the list by time, unless it is sorted by something else. */
  byTime: boolean;
}

export const sessionKey = (item: SessionItem) => 'session:' + item.id;
export const chatIdOf = (item: SessionItem) => item.remoteId ?? item.id;

export const isActive = (row: ChatRow, active?: string) =>
  row.kind === 'session' && active != null && (row.item.id === active || row.item.remoteId === active);

export const isPinned = (row: ChatRow) => row.kind === 'session' && row.item.custom.pinned;

/** New projects start folded. No project starts open. */
export const isFolded = (folded: TreePrefs['folded'], id: string) => folded[id] ?? id !== NO_PROJECT;

function stateOf(item: SessionItem, unread: boolean): ChatState {
  const status = sessionStatus(item.custom);
  return status === 'idle' && unread ? 'unread' : status;
}

/** Indents a chat under its parent only while the parent is listed right above it. */
function nest(rows: readonly SessionTreeRow[]): SessionTreeRow[] {
  const line: SessionTreeRow[] = [];
  return rows.map((row) => {
    while (line.length > 0 && chatIdOf(line[line.length - 1]!.item) !== row.item.custom.parentChatId) line.pop();
    const depth = Math.min(line.length, 2) as 0 | 1 | 2;
    line.push(row);
    return row.depth === depth ? row : { ...row, depth };
  });
}

const timeOf = (row: ChatRow) => (row.kind === 'linked' ? row.updatedAt : row.item.custom.updatedAt);

/** Places linked chats among the unpinned ones by time, never between a chat and its forks. */
function withLinked(rows: readonly ChatRow[], linked: readonly LinkedTreeRow[], byTime: boolean): ChatRow[] {
  if (!byTime) return [...rows, ...linked];
  const out = [...rows];
  for (const chat of linked) {
    const at = out.findIndex(
      (row, i) =>
        !isPinned(row) && !(row.kind === 'session' && (row.depth > 0 || row.bot)) && blockTime(out, i) < chat.updatedAt,
    );
    out.splice(at < 0 ? out.length : at, 0, chat);
  }
  return out;
}

function blockTime(rows: readonly ChatRow[], start: number): number {
  let latest = timeOf(rows[start]!);
  for (let i = start + 1; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.kind !== 'session' || row.depth === 0) break;
    latest = Math.max(latest, timeOf(row));
  }
  return latest;
}

const URGENCY = ['needs-you', 'unread', 'running'] as const;

function summarize(rows: readonly ChatRow[]): ProjectSummary | undefined {
  for (const state of URGENCY) {
    const waiting = rows.filter((row) => !row.offline && row.state === state);
    if (waiting[0]) return { state, count: waiting.length, first: waiting[0] };
  }
}

interface Members {
  sessions: SessionTreeRow[];
  bots: SessionTreeRow[];
  home?: SessionTreeRow;
}

function collect(input: TreeInput): Map<string, Members> {
  const known = new Set(input.projects.map((project) => project.id));
  const direct = new Map<string, ProjectBot>();
  for (const bots of input.bots.values())
    for (const bot of bots) if (bot.chatId && !bot.removedAt) direct.set(bot.chatId, bot);
  const members = new Map<string, Members>();
  for (const { items, depths } of input.groups) {
    for (const item of items) {
      const bot = direct.get(chatIdOf(item));
      const loose = item.custom.noProject || !known.has(item.custom.projectId);
      if (bot && loose) continue;
      const id = loose ? NO_PROJECT : item.custom.projectId;
      const row: SessionTreeRow = {
        kind: 'session',
        key: sessionKey(item),
        title: bot?.name ?? item.title ?? 'Untitled session',
        item,
        depth: depths[item.id] ?? 0,
        state: stateOf(item, input.isUnread(item)),
        offline: input.isOffline(item),
        bot,
      };
      const group = members.get(id) ?? { sessions: [], bots: [] };
      members.set(id, group);
      if (!bot) group.sessions.push(row);
      else if (bot.coordinator) group.home = row;
      else group.bots.push(row);
    }
  }
  return members;
}

function buildGroup(input: TreeInput, id: string, project: Project | undefined, members?: Members): ProjectGroup {
  const { prefs, active, held } = input;
  const sessions = nest(members?.sessions ?? []);
  // A bot has no row of its own (D68), except while it is doing something.
  const bots = prefs.activityInFolded ? (members?.bots ?? []).filter((row) => row.state !== 'idle') : [];
  const pinned = sessions.reduce((end, row, i) => (isPinned(row) || (row.depth > 0 && end === i) ? i + 1 : end), 0);
  const own = [...sessions.slice(0, pinned), ...bots, ...sessions.slice(pinned)];
  const all = withLinked(own, input.linked.get(id) ?? [], input.byTime);
  const folded = isFolded(prefs.folded, id);
  const rows = folded && prefs.activityInFolded ? preview(all, held) : folded ? [] : all;
  const home = members?.home;
  const hidden = folded && rows.length === 0 ? [...all, ...(prefs.activityInFolded ? [] : (members?.bots ?? []))] : [];
  const chats = [...sessions, ...(members?.bots ?? [])];
  return {
    id,
    project,
    pinned: prefs.pinnedProjects.includes(id),
    folded,
    open: !!home && isActive(home, active),
    current: rows.some((row) => isActive(row, active)) ? undefined : chats.find((row) => isActive(row, active)),
    summary: summarize(home ? [home, ...hidden] : hidden),
    rows,
    empty: all.length === 0,
  };
}

/** What a folded project still lists: pinned chats and the ones that need attention, in their usual order. */
function preview(rows: readonly ChatRow[], held?: string): ChatRow[] {
  const kept = rows.filter((row) => isPinned(row) || row.state !== 'idle' || row.key === held);
  const nested = nest(kept.filter((row): row is SessionTreeRow => row.kind === 'session'));
  let i = 0;
  return kept.map((row) => (row.kind === 'session' ? nested[i++]! : row));
}

export function projectTree(input: TreeInput): ProjectGroup[] {
  const { projects, prefs } = input;
  const members = collect(input);
  const byId = new Map(projects.map((project) => [project.id, project]));
  const pinned = prefs.pinnedProjects.filter((id) => byId.has(id) || id === NO_PROJECT);
  const order = [...pinned, ...[...byId.keys(), NO_PROJECT].filter((id) => !pinned.includes(id))];
  const hidden = new Set(prefs.hiddenProjects);
  return order
    .filter((id) => !hidden.has(id) && (id !== NO_PROJECT || members.get(id)?.sessions.length))
    .map((id) => buildGroup(input, id, byId.get(id), members.get(id)));
}

/** Every listed chat in sidebar order. */
export const chatRows = (groups: readonly ProjectGroup[]) => groups.flatMap((group) => group.rows);
