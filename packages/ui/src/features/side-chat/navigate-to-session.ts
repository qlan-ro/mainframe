/**
 * navigateToSession — routes a session-navigation request (AppShell's session
 * navigator, the global toast deep link) to its real target (todo #344, UI
 * rule 2).
 *
 * A side chat is never in the thread list, so switching to its id directly
 * would leave aui's `fetch` guard (`chats-remote-adapter.ts`) rejecting it —
 * the request must resolve to the PARENT instead, with the side chat's tab in
 * front of the parent's workspace.
 * The registry answers most calls synchronously; `getChat` is the fallback for
 * an id the registry hasn't seen yet (a toast that outlives a reload).
 */
import type { Chat } from '@qlan-ro/mainframe-types';
import { isSideChat, parentOfSideChat, registerSideChat } from './side-chat-ids';
import { openSideChatTab } from './use-side-chat-tab';

export interface NavigateToSessionDeps {
  /** False once the person has picked something else. */
  isCurrent: () => boolean;
  /** Answers whether the thread is the open one afterwards. */
  switchToThread: (id: string) => Promise<boolean>;
  /** Only called when the registry doesn't already recognize `id`. */
  getChat: (id: string) => Promise<Chat>;
}

async function askForParent(id: string, getChat: NavigateToSessionDeps['getChat']): Promise<string | undefined> {
  try {
    const chat = await getChat(id);
    if (!isSideChat(chat) || chat.parentChatId == null) return undefined;
    registerSideChat(chat.id, chat.parentChatId);
    return chat.parentChatId;
  } catch {
    // expected: an unknown id or an unreachable daemon. A plain switch still tries the id itself.
    return undefined;
  }
}

/** Whether the chat got on screen and nothing else was picked meanwhile. */
export async function navigateToSession(
  id: string,
  { isCurrent, switchToThread, getChat }: NavigateToSessionDeps,
): Promise<boolean> {
  const parentId = parentOfSideChat(id) ?? (await askForParent(id, getChat));
  if (!isCurrent()) return false;
  const switched = switchToThread(parentId ?? id).catch(() => false);
  if (parentId != null) openSideChatTab(id, parentId);
  return (await switched) && isCurrent();
}
