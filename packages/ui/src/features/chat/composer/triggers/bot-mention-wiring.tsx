import { useCallback, useMemo } from 'react';
import { BotFace } from '@/components/ui/bot-face';
import type { TriggerItem } from '@/components/trigger-engine/types';
import { botMentionId, botMentionItem, isBotMentionType, mentionedBot } from '../bot-mention-items';
import { useBotMentions } from '../bot-mentions';
import { useHasBotMention, type LexicalComposerBridge } from '../lexical/lexical-bridge';
import { sessionItemTestId } from '../sessions/session-trigger-wiring';

export function useMentionItems(sessions: readonly TriggerItem[], lexical: LexicalComposerBridge | null) {
  const bots = useBotMentions()?.bots;
  const hasSelection = useHasBotMention(lexical);
  return useMemo(() => {
    if (!bots || !lexical) return sessions;
    const own = new Set(bots.map(({ conversation }) => conversation));
    const others = sessions.filter(({ id }) => !own.has(id));
    return hasSelection ? others : [...bots.map(botMentionItem), ...others];
  }, [bots, lexical, hasSelection, sessions]);
}

export function useMentionGlyph() {
  const bots = useBotMentions()?.bots;
  return useCallback(
    (item: TriggerItem) => {
      const bot = mentionedBot(bots, item.id);
      return bot && <BotFace face={bot.face} size={20} />;
    },
    [bots],
  );
}

export function mentionItemTestId(item: TriggerItem) {
  return isBotMentionType(item.type) ? `composer-bot-item-${botMentionId(item.id)}` : sessionItemTestId(item);
}
