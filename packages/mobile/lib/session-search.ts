import type { ChatTextHit } from '@qlan-ro/mainframe-client-core/api/chat-reading';
import type { SessionFilters } from '@qlan-ro/mainframe-client-core/sessions/filter/apply-session-filters';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { isSideChat } from '@qlan-ro/mainframe-client-core/side-band/session-events';
import type { Chat, Project } from '@qlan-ro/mainframe-types';
import type { SessionRowVM } from '../components/SessionRow';
import { MV_ADAPTERS } from '../theme/tokens';
import { filterSessions, sessionRow, type ListedSession, type ListState } from './session-list';

export interface FoundSession extends SessionRowVM {
  /** Where the words were found, when they aren't in the name. */
  where?: string;
  archived?: boolean;
}

export interface FoundGroup {
  label?: string;
  rows: FoundSession[];
}

interface Search {
  query: string;
  projects: Project[];
  filters: SessionFilters;
  /** What the chats themselves say, by session. */
  said: ReadonlyMap<string, ChatTextHit>;
  state: ListState;
}

/** Archived sessions that would have had a row of their own. */
export const archivedSessions = (chats: Chat[]): ListedSession[] =>
  chats
    .filter((chat) => chat.status === 'archived' && !isSideChat(chat) && !chat.delegation && !chat.automationRunId)
    .filter((chat) => !chat.moved?.chatId)
    .map((chat) => ({ ...chatToSessionItem(chat), status: 'archived' as const }) as ListedSession);

const has = (value: string | null | undefined, query: string) => value?.toLowerCase().includes(query) ?? false;

const agentLabel = (id: string) => MV_ADAPTERS[id]?.label ?? id;

type Found = { rank: number; where?: string };

/** The best place `query` is found in a session: its pull request, its name, what it works on, then its chat. */
function find({ id, title, custom }: ListedSession, query: string, project: string | undefined, said: Search['said']) {
  const number = /^#?(\d+)$/.exec(query)?.[1];
  const pulls = number ? custom.detectedPrs.filter((pr) => String(pr.number) === number) : [];
  const places: (Found | false | undefined)[] = [
    pulls.some(({ source }) => source === 'created') && { rank: 0, where: `Opened pull request #${number}` },
    pulls.length > 0 && { rank: 1, where: `Mentions pull request #${number}` },
    has(title, query) && { rank: 2 },
    has(custom.branchName, query) && { rank: 3, where: `Branch ${custom.branchName}` },
    has(project, query) && { rank: 4 },
    has(agentLabel(custom.adapterId), query) && { rank: 4, where: agentLabel(custom.adapterId) },
  ];
  const place = places.find((found) => !!found);
  if (place) return place;
  const hit = said.get(id);
  return hit && { rank: 5, where: `${hit.role === 'user' ? 'You' : agentLabel(custom.adapterId)}: ${hit.snippet}` };
}

function scopeLabels({ filterProjectIds, statusFilter, selectedTags, selectedSynthetic }: SessionFilters) {
  const [only, ...more] = filterProjectIds;
  const others = statusFilter !== 'all' || selectedTags.size > 0 || selectedSynthetic.size > 0;
  if (!only && !others) return;
  return {
    project: only && !more.length && !others ? only : undefined,
    rest: others ? 'Other sessions' : 'Other projects',
  };
}

/** Everything that matches: what the list showed first, then the other sessions, then archived ones. */
export function searchSessions(items: ListedSession[], archived: ListedSession[], search: Search): FoundGroup[] {
  const { projects, filters, said, state } = search;
  const query = search.query.trim().toLowerCase();
  const names = new Map(projects.map(({ id, name }) => [id, name]));
  const rowsOf = (sessions: ListedSession[], extra: Partial<FoundSession> = {}) =>
    sessions
      .flatMap((item) => {
        const project = names.get(item.custom.projectId);
        const found = find(item, query, project, said);
        return found ? [{ item, found, project }] : [];
      })
      .sort((a, b) => a.found.rank - b.found.rank || b.item.custom.updatedAt - a.item.custom.updatedAt)
      .map(({ item, found, project }) => ({ ...sessionRow(item, project, state), where: found.where, ...extra }));

  const labels = scopeLabels(filters);
  const shown = new Set((labels ? filterSessions(items, filters) : items).map(({ id }) => id));
  const here = rowsOf(items.filter(({ id }) => shown.has(id)));
  const rest = rowsOf(items.filter(({ id }) => !shown.has(id)));
  const old = rowsOf(archived, { archived: true, unread: false });
  if (!here.length && !rest.length && !old.length) return [];
  const first = labels && { label: (labels.project && names.get(labels.project)) ?? 'Your filters', rows: here };
  return [first ?? { rows: here }, { label: labels?.rest, rows: rest }, { label: 'Archived', rows: old }].filter(
    (group) => group.rows.length > 0 || group === first,
  );
}
