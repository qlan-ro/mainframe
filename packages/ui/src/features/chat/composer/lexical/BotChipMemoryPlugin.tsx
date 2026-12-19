'use client';

/**
 * Keeps a selected bot chip through a remount. While the chip is in the field
 * its identity is remembered for the thread (`bot-mention-memory.ts`). A
 * remounted field, which reads the draft back as plain text, gets the same
 * chip again only when the directory confirms that bot. Otherwise the label
 * stays text and the send path holds it until the person picks the bot again
 * or deletes the name.
 */
import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $getRoot, $isElementNode, $isTextNode, type ElementNode, type LexicalNode } from 'lexical';
import { $createDirectiveNode } from '@assistant-ui/react-lexical';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import { botMentionItem } from '../bot-mention-items';
import { useBotMentions, type BotMention } from '../bot-mentions';
import { confirmBot, forgetBot, recallBot, rememberBot, type RememberedBot } from '../bot-mention-memory';
import { AUI_SYNC_TAG } from './aui-sync-tag';
import { $readBotMentionDraft } from './bot-mention-draft';
import { $readEditorText } from './lexical-edits';

type LabelRange = { paragraph: ElementNode; from: number; to: number };

/** Where the remembered label lies in one paragraph, unless a chip straddles either end. */
function $labelRange({ start, label }: RememberedBot): LabelRange | null {
  let offset = 0;
  for (const paragraph of $getRoot().getChildren()) {
    const from = start - offset;
    const to = from + label.length;
    offset += paragraph.getTextContentSize() + 1;
    if (from < 0 || start + label.length >= offset) continue;
    if (!$isElementNode(paragraph)) return null;
    let at = 0;
    for (const child of paragraph.getChildren()) {
      const end = at + child.getTextContentSize();
      const straddles = (at < from && end > from) || (at < to && end > to);
      if (straddles && !$isTextNode(child)) return null;
      at = end;
    }
    return { paragraph, from, to };
  }
  return null;
}

/** Puts the bot's chip back over its label. The composer text does not change. */
function $placeBotChip({ paragraph, from, to }: LabelRange, label: string, bot: BotMention): void {
  const nodes: LexicalNode[] = [];
  let at = 0;
  for (const child of paragraph.getChildren()) {
    const size = child.getTextContentSize();
    const pieces = $isTextNode(child)
      ? child.splitText(...[from - at, to - at].filter((n) => n > 0 && n < size))
      : [child];
    for (const piece of pieces) {
      if (at >= from && at < to) nodes.push(piece);
      at += piece.getTextContentSize();
    }
  }
  const { id, type } = botMentionItem(bot);
  nodes[0]?.insertBefore($createDirectiveNode({ id, type, label }, label));
  for (const node of nodes) node.remove();
}

export function BotChipMemoryPlugin() {
  const [editor] = useLexicalComposerContext();
  const threadId = useActiveThreadId();
  const mentions = useBotMentions();
  const bots = mentions?.bots;
  const workerId = mentions?.scope.workerId;
  const projectId = mentions?.scope.projectId;
  useEffect(() => {
    if (!threadId || !bots || !workerId || !projectId) return;
    let hadChip = false;
    const sync = (synced: boolean) => {
      const state = editor.getEditorState();
      const target = state.read($readBotMentionDraft)?.targets[0];
      const bot = target && bots.find(({ id }) => id === target.id);
      if (target) {
        hadChip = true;
        const { shared, label, start } = target;
        if (bot) rememberBot(threadId, { botId: bot.id, shared, label, start, workerId, projectId });
        return;
      }
      const remembered = recallBot(threadId, state.read($readEditorText));
      const removed = hadChip && !(synced && remembered);
      hadChip = false;
      if (removed) return forgetBot(threadId);
      const confirmed = remembered && confirmBot(remembered, bots, { workerId, projectId });
      if (!confirmed || !state.read(() => $labelRange(remembered))) return;
      editor.update(
        () => {
          const range = $labelRange(remembered);
          if (range) $placeBotChip(range, remembered.label, confirmed);
        },
        { tag: 'history-merge' },
      );
    };
    sync(true);
    return editor.registerUpdateListener(({ tags }) => sync(tags.has(AUI_SYNC_TAG)));
  }, [editor, threadId, bots, workerId, projectId]);
  return null;
}
