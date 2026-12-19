import { useMemo } from 'react';
import type { TriggerItem } from '@/components/trigger-engine/types';
import { botMentionGlyph, botMentionId, botMentionItem, isBotMentionType } from '../bot-mention-items';
import { useBotMentions } from '../bot-mentions';
import { useHasBotMention, type LexicalComposerBridge } from '../lexical/lexical-bridge';
import { sessionItemGlyph, sessionItemTestId } from '../sessions/session-trigger-wiring';

export function useMentionItems(sessions: readonly TriggerItem[], lexical: LexicalComposerBridge | null) {
  const bots = useBotMentions()?.bots;
  const hasSelection = useHasBotMention(lexical);
  return useMemo(
    () => (bots && lexical && !hasSelection ? [...bots.map(botMentionItem), ...sessions] : sessions),
    [bots, lexical, hasSelection, sessions],
  );
}

export function mentionItemTestId(item: TriggerItem) {
  return isBotMentionType(item.type) ? `composer-bot-item-${botMentionId(item.id)}` : sessionItemTestId(item);
}

export function mentionItemGlyph(item: TriggerItem) {
  return isBotMentionType(item.type) ? botMentionGlyph(item) : sessionItemGlyph(item);
}
