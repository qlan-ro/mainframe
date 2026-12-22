/** The phone's Workspace: the HTML files each chat has open, for as long as the page lives. */
import { create } from 'zustand';

export interface EmbedTab {
  path: string;
  /** Raised each time the file is opened again, which reads it again. */
  request: number;
}

export interface ChatWorkspace {
  tabs: EmbedTab[];
  active: string | null;
  /** Shown in place of the transcript. */
  open: boolean;
}

export const EMPTY_WORKSPACE: ChatWorkspace = { tabs: [], active: null, open: false };

interface EmbedWorkspaceStore {
  chats: Record<string, ChatWorkspace>;
  openFile: (chatId: string, path: string) => void;
  select: (chatId: string, path: string) => void;
  closeFile: (chatId: string, path: string) => void;
  show: (chatId: string, open: boolean) => void;
}

export const useEmbedWorkspace = create<EmbedWorkspaceStore>()((set) => {
  const update = (chatId: string, next: (chat: ChatWorkspace) => ChatWorkspace) =>
    set(({ chats }) => ({ chats: { ...chats, [chatId]: next(chats[chatId] ?? EMPTY_WORKSPACE) } }));
  return {
    chats: {},
    openFile: (chatId, path) =>
      update(chatId, ({ tabs }) => ({
        tabs: tabs.some((tab) => tab.path === path)
          ? tabs.map((tab) => (tab.path === path ? { ...tab, request: tab.request + 1 } : tab))
          : [...tabs, { path, request: 0 }],
        active: path,
        open: true,
      })),
    select: (chatId, path) => update(chatId, (chat) => ({ ...chat, active: path })),
    closeFile: (chatId, path) =>
      update(chatId, ({ tabs, active, open }) => {
        const at = tabs.findIndex((tab) => tab.path === path);
        const left = tabs.filter((tab) => tab.path !== path);
        const neighbour = left[Math.min(at, left.length - 1)]?.path ?? null;
        return { tabs: left, active: active === path ? neighbour : active, open: open && left.length > 0 };
      }),
    show: (chatId, open) => update(chatId, (chat) => ({ ...chat, open: open && chat.tabs.length > 0 })),
  };
});
