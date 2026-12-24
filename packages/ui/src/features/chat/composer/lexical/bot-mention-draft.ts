import { $getRoot, $isElementNode } from 'lexical';
import { $isDirectiveNode } from '@assistant-ui/react-lexical';
import { botMentionId, isBotMentionType, SHARED_BOT } from '../bot-mention-items';
import { $readEditorText } from './lexical-edits';

export interface BotMentionTarget {
  readonly id: string | null;
  readonly shared: boolean;
  readonly key: string;
  readonly label: string;
  /** Where the chip's label starts in the composer text. */
  readonly start: number;
}

export interface BotMentionDraft {
  readonly targets: readonly BotMentionTarget[];
  readonly text: string;
  readonly question: string;
  readonly hasReferences: boolean;
}

export function $readBotMentionDraft(): BotMentionDraft | null {
  const targets: BotMentionTarget[] = [];
  let hasReferences = false;
  let offset = 0;
  const lines = $getRoot()
    .getChildren()
    .map((paragraph) => {
      if (!$isElementNode(paragraph)) {
        offset += paragraph.getTextContentSize() + 1;
        return paragraph.getTextContent();
      }
      const line = paragraph
        .getChildren()
        .map((node) => {
          const text = node.getTextContent();
          const start = offset;
          offset += text.length;
          if (!$isDirectiveNode(node)) return text;
          const item = node.getDirectiveItem();
          if (!isBotMentionType(item.type)) {
            if (text.startsWith('@')) hasReferences = true;
            return text;
          }
          const shared = item.type === SHARED_BOT;
          targets.push({ id: botMentionId(item.id), shared, key: node.getKey(), label: text, start });
          return '';
        })
        .join('');
      offset += 1;
      return line;
    });
  return targets.length ? { targets, hasReferences, text: $readEditorText(), question: lines.join('\n').trim() } : null;
}
