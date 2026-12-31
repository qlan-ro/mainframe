import { limitStop, limitWord } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import { MEMBER_LINK } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { memberName } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import type { Chat, MovedTo, Project } from '@qlan-ro/mainframe-types';
import {
  applySessionFilters,
  type SessionFilters,
} from '@qlan-ro/mainframe-client-core/sessions/filter/apply-session-filters';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { arrangeSessions, type SortMode } from '@qlan-ro/mainframe-client-core/sessions/view-model/group-sessions';
import { formatRelativeTime } from '@qlan-ro/mainframe-client-core/sessions/view-model/relative-time';
import { sessionStatus } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-status';
import { listedThreadItemsToSessionItems } from '@qlan-ro/mainframe-client-core/sessions/view-model/task-chats';
import { isSideChat } from '@qlan-ro/mainframe-client-core/side-band/session-events';
import { coordinatorRole, placedName } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import type { Bots } from './bot-names';
import type { SessionRowVM } from '../components/SessionRow';
import { isNew } from '../store/read-marks';
import { unsentWord, type UnsentMessage } from './unsent-message';

export function listedMobileSessions(
  chats: Chat[],
  listedAutomationIds: ReadonlySet<string> = new Set(),
  marks: ReadonlyMap<string, string> = new Map(),
) {
  return listedThreadItemsToSessionItems(
    chats
      .filter((chat) => !isSideChat(chat))
      .map((chat) => {
        const item = chatToSessionItem(chat);
        const unread = isNew(marks, chat.id, chat.unreadAt);
        return {
          ...item,
          custom: {
            ...item.custom,
            unread,
            unseenFailure: !!chat.failedAt && unread && item.custom.displayStatus === 'idle',
            reason: chat.waitingReason,
            fullReview: chat.requiresFullReview || chat.waitingReason === 'plan',
            // A proposal or a suggested hand-off waits like a permission request.
            hasPending: item.custom.hasPending || chat.decisionWaiting === true,
            hiddenAutomationChat: chat.automationRunId != null && !listedAutomationIds.has(chat.id),
          },
        };
      }),
  );
}

export function stateWord(reason: unknown) {
  if (reason === 'permission') return 'Permission';
  if (reason === 'question') return 'Question';
  if (reason === 'plan') return 'Plan';
  return undefined;
}

export function needsAttention({ custom }: ReturnType<typeof listedMobileSessions>[number]) {
  if (sessionStatus(custom) === 'needs-you') return true;
  if (limitStop(custom.stoppedBy, 0)?.byItself) return false;
  return 'unseenFailure' in custom && custom.unseenFailure === true;
}

export interface MobileSessionGroup {
  label: string;
  rows: SessionRowVM[];
}

/** In place of the time: who has a chat that was handed over, or that a move isn't finished. */
function whereItWent({ to }: MovedTo, members: readonly CloudMember[]): string {
  if (!to.startsWith(MEMBER_LINK)) return 'Moving';
  const name = memberName(members, to.slice(MEMBER_LINK.length));
  return name ? `With ${name}` : 'Handed off';
}

export interface ListState {
  bots?: Bots;
  /** The list stands under the project's name. */
  underProject?: boolean;
  /** Everyone in the person's shared projects. */
  members?: readonly CloudMember[];
  now?: number;
  /** Messages that didn't go out, by session. */
  unsent?: ReadonlyMap<string, UnsentMessage>;
}

export type ListedSession = ReturnType<typeof listedMobileSessions>[number];

export function sessionRow(
  { id, title, custom }: ListedSession,
  project: string | undefined,
  { members = [], now = Date.now(), unsent, bots, underProject }: ListState,
): SessionRowVM {
  const status = sessionStatus(custom);
  const limit = limitStop(custom.stoppedBy, now);
  const waits = unsent?.get(id);
  const bot = bots?.get(id);
  const place = custom.noProject ? undefined : project;
  return {
    id,
    title: bot ? placedName(bot.name, underProject ? undefined : place) : (title ?? 'Untitled session'),
    project:
      bot && place ? (bot.coordinator ? coordinatorRole(bot.name) : 'Bot') : custom.noProject ? 'No project' : project,
    pinned: custom.pinned,
    failed: status === 'idle' && (limit ? !limit.byItself : 'unseenFailure' in custom && custom.unseenFailure === true),
    failureReason: custom.failureReason,
    limit: limit && status === 'idle' ? limitWord(limit, now).replace(/^(at|on) /, 'Continues $1 ') : undefined,
    stillRuns: custom.servers?.map(({ command, port }) => `${command}, port ${port}`).join(' and ') || undefined,
    reason: 'reason' in custom ? stateWord(custom.reason) : undefined,
    answerable:
      custom.displayStatus === 'waiting' && !custom.delegation && !('fullReview' in custom && custom.fullReview),
    time: custom.moved ? whereItWent(custom.moved, members) : formatRelativeTime(custom.updatedAt, now),
    working: status === 'running',
    attention: status === 'needs-you',
    unread: 'unread' in custom && custom.unread === true,
    unsent: waits && { word: unsentWord(waits), text: waits.text || 'Pictures' },
    temporary: custom.temporary,
  };
}

/** What the list's filters leave. A session that failed counts as one that needs the person. */
export function filterSessions(items: ListedSession[], filters: SessionFilters) {
  const needsYou = filters.statusFilter === 'needs-you';
  return applySessionFilters(
    needsYou ? items.filter(needsAttention) : items,
    needsYou ? { ...filters, statusFilter: 'all' } : filters,
  );
}

export function mobileSessionGroups(
  items: ListedSession[],
  projects: Project[],
  filters: SessionFilters,
  sort: SortMode,
  state: ListState = {},
): MobileSessionGroup[] {
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const visible = filterSessions(items, filters);
  const waiting = visible.filter(needsAttention).sort((a, b) => b.custom.updatedAt - a.custom.updatedAt);
  const rest = visible.filter((item) => !needsAttention(item));
  const groups = arrangeSessions(rest, sort, state.now ?? Date.now(), projects);
  const rowsOf = ({ items, depths }: (typeof groups)[number], own: ListState) =>
    items.map((item) => ({
      ...sessionRow(item, names.get(item.custom.projectId), own),
      depth: depths[item.id] ?? 0,
    }));
  const listed = groups.map((group) => ({
    label: group.label,
    rows: rowsOf(group, { ...state, underProject: sort === 'project' }),
  }));
  if (!waiting.length) return listed;
  return [{ label: 'Needs you', rows: rowsOf({ label: '', items: waiting, depths: {} }, state) }, ...listed];
}
