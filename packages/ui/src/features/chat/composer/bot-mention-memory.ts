import type { BotMention, BotScope } from './bot-mentions';

export interface RememberedBot {
  readonly botId: string;
  readonly shared: boolean;
  readonly label: string;
  readonly start: number;
  readonly workerId: string;
  readonly projectId: string;
}

const remembered = new Map<string, RememberedBot>();

export function rememberBot(threadId: string, bot: RememberedBot): void {
  remembered.set(threadId, bot);
}

export function forgetBot(threadId: string): void {
  remembered.delete(threadId);
}

/** Forgets the bot and hands it over, for a message that waits off screen. */
export function takeBot(threadId: string): RememberedBot | undefined {
  const bot = remembered.get(threadId);
  remembered.delete(threadId);
  return bot;
}

/** The thread's remembered bot while its label is still where it was in `text`. */
export function recallBot(threadId: string, text: string): RememberedBot | undefined {
  const bot = remembered.get(threadId);
  return bot && text.slice(bot.start, bot.start + bot.label.length) === bot.label ? bot : undefined;
}

/** The directory's bot, only when its id, name, audience, worker and project all still match. */
export function confirmBot(bot: RememberedBot, bots: readonly BotMention[], scope: BotScope): BotMention | undefined {
  if (scope.workerId !== bot.workerId || scope.projectId !== bot.projectId) return undefined;
  return bots.find(({ id, name, shared }) => id === bot.botId && shared === bot.shared && `@${name}` === bot.label);
}
