import type { Chat, Project } from '@qlan-ro/mainframe-types';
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

export function mobileSessionGroups(
  items: ReturnType<typeof listedMobileSessions>,
  projects: Project[],
  filters: SessionFilters,
  sort: SortMode,
  search: string,
  unread: ReadonlySet<string> = new Set(),
  now = Date.now(),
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
  return arrangeSessions(visible, sort, now, projects).map(({ label, items, depths }) => ({
    label,
    rows: items.map(({ id, title, custom }) => {
      const status = sessionStatus(custom);
      return {
        id,
        title: title ?? 'Untitled session',
        adapter: custom.adapterId,
        model: custom.model,
        time: formatRelativeTime(custom.updatedAt, now),
        depth: depths[id] ?? 0,
        working: status === 'running',
        attention: status === 'needs-you',
        unread: unread.has(id),
        temporary: custom.temporary,
      };
    }),
  }));
}
