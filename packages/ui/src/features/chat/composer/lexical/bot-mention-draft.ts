import { $getRoot, $isElementNode } from 'lexical';
import { $isDirectiveNode } from '@assistant-ui/react-lexical';
import { botMentionId, isBotMentionType, SHARED_BOT } from '../bot-mention-items';
import { $readEditorText } from './lexical-edits';

export interface BotMentionDraft {
  readonly targets: readonly { id: string | null; shared: boolean; key: string }[];
  readonly text: string;
  readonly question: string;
  readonly hasReferences: boolean;
}

export function $readBotMentionDraft(): BotMentionDraft | null {
  const targets: BotMentionDraft['targets'][number][] = [];
  let hasReferences = false;
  const lines = $getRoot()
    .getChildren()
    .map((paragraph) => {
      if (!$isElementNode(paragraph)) return paragraph.getTextContent();
      return paragraph
        .getChildren()
        .map((node) => {
          const text = node.getTextContent();
          if (!$isDirectiveNode(node)) return text;
          const item = node.getDirectiveItem();
          if (!isBotMentionType(item.type)) {
            if (text.startsWith('@')) hasReferences = true;
            return text;
          }
          targets.push({ id: botMentionId(item.id), shared: item.type === SHARED_BOT, key: node.getKey() });
          return '';
        })
        .join('');
    });
  return targets.length ? { targets, hasReferences, text: $readEditorText(), question: lines.join('\n').trim() } : null;
}
