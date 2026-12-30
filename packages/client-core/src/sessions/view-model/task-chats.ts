/**
 * Task chats — the child chats an agent delegates through the orchestration
 * MCP server (`Chat.delegation`) — live inside their parent's transcript, in
 * the `delegate_task` card, not in any session list. The sidebar, the
 * archived dialog, search, the `@`-session picker and the boot auto-open all
 * read through here.
 *
 * One exception keeps nothing orphaned: a task chat whose parent is gone
 * from the loaded set (deleted or discarded — the list carries archived
 * chats too) stays listed, since it has no card left to open it from.
 *
 * The original of a chat that moved to another of the person's workers is left
 * out here too, and its task chats are then listed like orphans.
 *
 * A bot's answer that waits for the person is left out while the session that
 * asked shows its request.
 *
 * Pure: no daemon calls, no React.
 */
import {
  regularThreadItemsToSessionItems,
  threadItemsToSessionItems,
  type SessionCustom,
  type SessionItem,
  type ThreadListEntry,
} from './chat-to-thread-custom';
import { sessionStatus } from './session-status';

/** Every id a loaded chat answers to: the thread id and its daemon id. */
export function loadedChatIds(items: readonly SessionItem[]): Set<string> {
  const ids = new Set<string>();
  for (const it of items) {
    ids.add(it.id);
    if (it.remoteId != null) ids.add(it.remoteId);
  }
  return ids;
}

/** True for a task chat whose parent is loaded — it has a card to live in, so no list row. */
export function isNestedTaskChat(
  custom: Pick<SessionCustom, 'delegation' | 'parentChatId'>,
  loadedIds: ReadonlySet<string>,
): boolean {
  const parent = custom.parentChatId;
  return custom.delegation != null && parent != null && loadedIds.has(parent);
}

/** True once the chat this one became on another worker is there. That one is the only entry from then on. */
export const isReplaced = ({ moved }: Pick<SessionCustom, 'moved'>): boolean => moved?.chatId != null;

/** The listed sessions that show what a bot they asked, or a task of theirs, waits for. */
function sessionsShowingRequests(loaded: readonly SessionItem[], loadedIds: ReadonlySet<string>): Set<string> {
  return loadedChatIds(
    loaded.filter(
      ({ status, custom }) =>
        custom.delegatedWaiting && status !== 'archived' && !isReplaced(custom) && !isNestedTaskChat(custom, loadedIds),
    ),
  );
}

/** `items` minus nested task chats, bots' requests that show where they were asked, and replaced originals; `loaded` is the full loaded set the parents are looked up in. */
export function withoutTaskChats(items: readonly SessionItem[], loaded: readonly SessionItem[] = items): SessionItem[] {
  const loadedIds = loadedChatIds(loaded.filter((it) => !isReplaced(it.custom)));
  const showing = sessionsShowingRequests(loaded, loadedIds);
  const shownWhereAsked = ({ custom }: SessionItem) =>
    custom.askedByChatId != null && showing.has(custom.askedByChatId) && sessionStatus(custom) === 'needs-you';
  return items.filter(
    (it) =>
      !it.custom.hiddenAutomationChat &&
      !isReplaced(it.custom) &&
      !isNestedTaskChat(it.custom, loadedIds) &&
      !shownWhereAsked(it),
  );
}

/**
 * The regular sessions a list shows: archived chats and nested task chats
 * dropped. The parent lookup spans archived chats, so a task of an archived
 * parent stays inside that parent's card.
 */
export function listedThreadItemsToSessionItems(entries: readonly ThreadListEntry[]): SessionItem[] {
  return withoutTaskChats(regularThreadItemsToSessionItems(entries), threadItemsToSessionItems(entries));
}
