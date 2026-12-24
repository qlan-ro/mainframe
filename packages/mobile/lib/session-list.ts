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

export function listedMobileSessions(chats: Chat[], listedAutomationIds: ReadonlySet<string> = new Set()) {
  return listedThreadItemsToSessionItems(
    chats
      .filter((chat) => !isSideChat(chat))
      .map((chat) => {
        const item = chatToSessionItem(chat);
        return {
          ...item,
          custom: {
            ...item.custom,
            // A proposal or a suggested hand-off waits like a permission request.
            hasPending: item.custom.hasPending || chat.decisionWaiting === true,
            hiddenAutomationChat: chat.automationRunId != null && !listedAutomationIds.has(chat.id),
          },
        };
      }),
  );
}

export interface MobileSessionGroup {
  label: string;
  rows: SessionRowVM[];
}

/** Every project's coordinator has the same name, and so do sessions started from one prompt. */
function titlesInSeveralProjects(items: ReturnType<typeof listedMobileSessions>) {
  const first = new Map<string | undefined, string>();
  const repeated = new Set<string | undefined>();
  for (const { title, custom } of items) {
    if (!first.has(title)) first.set(title, custom.projectId);
    else if (first.get(title) !== custom.projectId) repeated.add(title);
  }
  return repeated;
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
  const visible = applySessionFilters(items, filters).filter(
    ({ title, custom }) =>
      !query ||
      [title, custom.adapterId, names.get(custom.projectId), custom.branchName].some((value) =>
        value?.toLowerCase().includes(query),
      ),
  );
  const ambiguous = titlesInSeveralProjects(visible);
  return arrangeSessions(visible, sort, now, projects).map(({ label, items, depths }) => ({
    label,
    rows: items.map(({ id, title, custom }) => {
      const status = sessionStatus(custom);
      return {
        id,
        title: title ?? 'Untitled session',
        project: ambiguous.has(title) ? names.get(custom.projectId) : undefined,
        adapter: custom.adapterId,
        model: custom.model,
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
