import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { create } from 'zustand';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
export type Listing = { data?: BotDirectory; error?: string; loading: boolean };
export const useDirectory = create<{ entries: Map<string, Listing> }>(() => ({ entries: new Map() }));
export function directBot(entries: Map<string, Listing>, chatId?: string | null) {
  if (!chatId) return;
  for (const entry of entries.values()) {
    const bot = entry.data?.bots.find((bot) => bot.chatId === chatId);
    if (bot) return bot;
  }
}

/** Where the bot that a session of `projectId` asks belongs. */
export const homeOf = (botId: string, projectId: string) =>
  useDirectory
    .getState()
    .entries.get(MY_WORK)
    ?.data?.bots.some((bot) => bot.id === botId)
    ? MY_WORK
    : projectId;

export function isSharedConversation(chatId: string) {
  return directBot(useDirectory.getState().entries, chatId)?.shared === true;
}
