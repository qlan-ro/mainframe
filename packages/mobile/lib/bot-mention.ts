import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { BotDirectory } from '@qlan-ro/mainframe-types';

interface Mentionable {
  name: string;
  /** Projects lists it, so it can be asked there. */
  listed: boolean;
}

const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isMentioned = (text: string, name: string) =>
  new RegExp(`(?:^|\\s)@${escape(name)}(?![\\p{L}\\p{N}_-])`, 'iu').test(text);

/** The bots a person can mean by `@` in `chatId`, apart from the one it belongs to. */
export function mentionableBots(
  directory: BotDirectory | undefined,
  shared: SharedBot[],
  chatId: string,
): Mentionable[] {
  const own = (directory?.bots ?? []).filter((bot) => !bot.removedAt && bot.chatId !== chatId);
  return [
    ...own.map(({ name, chatId }) => ({ name, listed: chatId !== null })),
    ...shared.map(({ name }) => ({ name, listed: true })),
  ];
}

/** The phone sends no question to a bot from another chat, so it says who gets the message instead. */
export function botMentionNote(text: string, bots: readonly Mentionable[]): string | undefined {
  const bot = bots.find(({ name }) => isMentioned(text, name));
  if (!bot) return undefined;
  const where = bot.listed ? `open ${bot.name} from Projects` : 'mention it in Mainframe on your computer';
  return `${bot.name} won’t see this message. To ask ${bot.name}, ${where}.`;
}
