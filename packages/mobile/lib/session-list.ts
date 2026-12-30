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
import type { SessionRowVM } from '../components/SessionRow';

export function listedMobileSessions(
  chats: Chat[],
  listedAutomationIds: ReadonlySet<string> = new Set(),
  seen: ReadonlyMap<string, string> = new Map(),
) {
  return listedThreadItemsToSessionItems(
    chats
      .filter((chat) => !isSideChat(chat))
      .map((chat) => {
        const item = chatToSessionItem(chat);
        return {
          ...item,
          custom: {
            ...item.custom,
            unseenFailure:
              !!chat.failedAt && seen.get(chat.id) !== chat.failedAt && item.custom.displayStatus === 'idle',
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

interface ListState {
  unread?: ReadonlySet<string>;
  /** Everyone in the person's shared projects. */
  members?: readonly CloudMember[];
  now?: number;
}

export function mobileSessionGroups(
  items: ReturnType<typeof listedMobileSessions>,
  projects: Project[],
  filters: SessionFilters,
  sort: SortMode,
  search: string,
  { unread = new Set(), members = [], now = Date.now() }: ListState = {},
): MobileSessionGroup[] {
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const query = search.trim().toLowerCase();
  const candidates = filters.statusFilter === 'needs-you' ? items.filter(needsAttention) : items;
  const visible = applySessionFilters(
    candidates,
    filters.statusFilter === 'needs-you' ? { ...filters, statusFilter: 'all' } : filters,
  ).filter(
    ({ title, custom }) =>
      !query ||
      [title, custom.adapterId, names.get(custom.projectId), custom.branchName].some((value) =>
        value?.toLowerCase().includes(query),
      ),
  );
  const waiting = visible.filter(needsAttention).sort((a, b) => b.custom.updatedAt - a.custom.updatedAt);
  const rest = visible.filter((item) => !needsAttention(item));
  const groups = arrangeSessions(rest, sort, now, projects);
  if (waiting.length) groups.unshift({ label: 'Needs you', items: waiting, depths: {} });
  return groups.map(({ label, items, depths }) => ({
    label,
    rows: items.map(({ id, title, custom }) => {
      const status = sessionStatus(custom);
      const limit = limitStop(custom.stoppedBy, now);
      return {
        id,
        title: title ?? 'Untitled session',
        project: custom.noProject ? 'No project' : names.get(custom.projectId),
        pinned: custom.pinned,
        failed:
          status === 'idle' && (limit ? !limit.byItself : 'unseenFailure' in custom && custom.unseenFailure === true),
        limit: limit && status === 'idle' ? limitWord(limit, now).replace(/^(at|on) /, 'Continues $1 ') : undefined,
        stillRuns: custom.servers?.map(({ command, port }) => `${command}, port ${port}`).join(' and ') || undefined,
        reason: 'reason' in custom ? stateWord(custom.reason) : undefined,
        answerable:
          custom.displayStatus === 'waiting' && !custom.delegation && !('fullReview' in custom && custom.fullReview),
        time: custom.moved ? whereItWent(custom.moved, members) : formatRelativeTime(custom.updatedAt, now),
        depth: depths[id] ?? 0,
        working: status === 'running',
        attention: status === 'needs-you',
        unread: unread.has(id),
        temporary: custom.temporary,
      };
    }),
  }));
}
