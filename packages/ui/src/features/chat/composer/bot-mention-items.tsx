import { Bot, Users } from 'lucide-react';
import type { TriggerItem } from '@/components/trigger-engine/types';
import type { BotMention } from './bot-mentions';

const BOT_ID_PREFIX = 'project-bot:';
export const PRIVATE_BOT = 'private-bot';
export const SHARED_BOT = 'shared-bot';

export const isBotMentionType = (type: string) => type === PRIVATE_BOT || type === SHARED_BOT;
export const botMentionId = (id: string) => (id.startsWith(BOT_ID_PREFIX) ? id.slice(BOT_ID_PREFIX.length) : null);

export function botMentionItem(bot: BotMention): TriggerItem {
  return {
    id: BOT_ID_PREFIX + bot.id,
    type: bot.shared ? SHARED_BOT : PRIVATE_BOT,
    label: bot.name,
    description:
      bot.description ??
      (bot.shared ? 'Shared bot · Visible to the project' : `Private bot${bot.worker ? ` · ${bot.worker}` : ''}`),
  };
}

export function botMentionGlyph(item: TriggerItem) {
  const Icon = item.type === SHARED_BOT ? Users : Bot;
  return <Icon size={14} className="shrink-0 text-muted-foreground" aria-hidden />;
}
